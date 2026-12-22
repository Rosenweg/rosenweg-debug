import { textSauber } from "../adb/schluessel.js";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import type { TokenPruefer } from "../anmeldung/geraeteToken.js";
import type { WebAnmeldung, WebPerson } from "../anmeldung/oidc.js";
import type { Register } from "../register/register.js";
import { quelleText, type Verwaltung } from "../verwaltung.js";

/**
 * HTTP und WebSocket: /gesund, Tunnel der Geräte (/geraet/tunnel), Web-Übersicht hinter authentik
 * (/anmelden, /web/api/…, statische Seiten aus dist/statisch) und Browser-ADB (/web/geraet/<id>/adb).
 */

export interface AppOptionen {
  verwaltung: Verwaltung;
  register: Register;
  tokenPruefen: TokenPruefer;
  /** null: Web-Anmeldung nicht eingerichtet (nur Tunnel und ADB-Ports). */
  anmeldung: WebAnmeldung | null;
  oeffentlicheUrl: string;
  adbName: string;
  webVerzeichnis: string;
  protokoll: (meldung: string) => void;
  /** Nur von diesen Adressen (Edge-Traefik) gelten X-Real-Ip/X-Forwarded-For. */
  vertrauteProxys?: string[];
}

const ARTEN: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".bin": "application/octet-stream",
  ".map": "application/json",
};

const SICHERHEIT = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "x-frame-options": "DENY",
  "content-security-policy":
    "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; frame-ancestors 'none'",
};

/**
 * Quelle eines HTTP-Aufrufs. X-Real-Ip/X-Forwarded-For nur, wenn die Verbindung
 * von einem vertrauten Proxy (Edge-Traefik) kommt; sonst die Socket-Adresse, damit
 * niemand im Netz die in der Bewilligung angezeigte Quelle fälschen kann.
 */
export function httpQuelle(req: IncomingMessage, vertraut: readonly string[] = []): string {
  const von = (req.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
  if (vertraut.includes(von)) {
    const kopf = (n: string) => {
      const w = req.headers[n];
      return (Array.isArray(w) ? w[0] : w)?.split(",")[0]?.trim();
    };
    const echt = kopf("x-real-ip") || kopf("x-forwarded-for");
    if (echt) return quelleText(echt, undefined).replace(/:0$/, "");
  }
  return quelleText(req.socket.remoteAddress, req.socket.remotePort);
}

/** Kleiner JSON-Körper; null, wenn zu gross oder unlesbar. */
async function koerper(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  const teile: Buffer[] = [];
  let laenge = 0;
  for await (const t of req as AsyncIterable<Buffer>) {
    laenge += t.length;
    if (laenge > 4096) return null;
    teile.push(t);
  }
  try {
    const w: unknown = JSON.parse(Buffer.concat(teile).toString("utf8"));
    return w && typeof w === "object" ? (w as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function json(res: ServerResponse, status: number, daten: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...SICHERHEIT });
  res.end(JSON.stringify(daten));
}

/** Seiten, die der Server selbst schreibt (Anmeldung, Fehler), im Rosenweg-Design (public/rosenweg.css). */
function html(res: ServerResponse, status: number, titel: string, text: string): void {
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...SICHERHEIT });
  res.end(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#2e6b4f"><title>${esc(titel)} – Rosenweg Debug</title><link rel="icon" href="/symbol.png"><link rel="stylesheet" href="/rosenweg.css"></head>
<body><header class="kopf"><div class="innen"><div class="kopfzeile"><span class="marke"><img src="/logo-rosenweg-technik.png" alt=""><span>Rosenweg Technik</span></span></div>
<h1>Rosenweg Debug</h1></div></header>
<main><div class="innen"><div class="karte"><div class="titel">${esc(titel)}</div><p>${esc(text)}</p><p><a class="knopf" href="/anmelden">Neu anmelden</a></p></div></div></main></body></html>`);
}

/** Ohne Anmeldung erreichbar, damit auch Anmelde- und Fehlerseiten im Rosenweg-Design erscheinen. */
const OEFFENTLICH = new Set(["/rosenweg.css", "/logo-rosenweg-technik.png", "/symbol.png"]);

export function appErstellen(o: AppOptionen): Server {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  const origin = new URL(o.oeffentlicheUrl).origin;

  async function statisch(pfad: string, res: ServerResponse): Promise<boolean> {
    const rel = normalize(decodeURIComponent(pfad)).replace(/^([/\\])+/, "");
    const voll = join(o.webVerzeichnis, rel === "" ? "index.html" : rel);
    if (!voll.startsWith(normalize(o.webVerzeichnis + sep)) && voll !== normalize(o.webVerzeichnis)) return false;
    try {
      const inhalt = await readFile(voll);
      const unveraenderlich = rel.startsWith("assets/");
      res.writeHead(200, {
        "content-type": ARTEN[extname(voll)] ?? "application/octet-stream",
        "cache-control": unveraenderlich ? "public, max-age=31536000, immutable" : "no-cache",
        ...SICHERHEIT,
      });
      res.end(inhalt);
      return true;
    } catch {
      return false;
    }
  }

  function geraeteListe() {
    return o.register.alle().map((g) => ({
      ...g,
      schluessel: undefined,
      adbConnect: `adb connect ${o.adbName}:${g.port}`,
      ...o.verwaltung.stand(g.geraeteId),
    }));
  }

  async function anfrage(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://x");
    const pfad = url.pathname;
    if (pfad === "/gesund") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end("ok\n");
      return;
    }
    if (req.method === "GET" && OEFFENTLICH.has(pfad) && (await statisch(pfad, res))) return;
    if (!o.anmeldung) {
      html(res, 503, "Rosenweg Debug", "Die Web-Übersicht ist noch nicht eingerichtet (OIDC fehlt).");
      return;
    }
    if (pfad === "/anmelden" && req.method === "GET") return o.anmeldung.anmelden(res);
    if (pfad === "/anmelden/zurueck" && req.method === "GET") {
      const r = await o.anmeldung.zurueckKommen(req, res);
      if (typeof r === "string") return html(res, 403, "Anmeldung", r);
      o.protokoll(`Web-Anmeldung: ${r.name} <${r.email}>`);
      res.writeHead(302, { location: "/" }).end();
      return;
    }
    if (pfad === "/abmelden") {
      o.anmeldung.abmelden(res);
      res.writeHead(302, { location: "/anmelden" }).end();
      return;
    }
    const person = o.anmeldung.person(req);
    if (!person) {
      if (pfad.startsWith("/web/api/")) return json(res, 401, { fehler: "nicht angemeldet" });
      res.writeHead(302, { location: "/anmelden" }).end();
      return;
    }
    if (pfad === "/web/api/ich" && req.method === "GET") return json(res, 200, { name: person.name, email: person.email });
    if (pfad === "/web/api/geraete" && req.method === "GET") return json(res, 200, { geraete: geraeteListe() });
    const vergessen = /^\/web\/api\/geraete\/([a-z2-7]{16})\/vergessen$/.exec(pfad);
    if (vergessen && req.method === "POST") {
      // gegen CSRF: gleicher Origin und eigener Kopf (geht nur per fetch)
      if (req.headers.origin !== origin || req.headers["x-rosenweg-debug"] !== "1") return json(res, 403, { fehler: "Herkunft" });
      const id = vergessen[1]!;
      if (o.verwaltung.istVerbunden(id)) return json(res, 409, { fehler: "Gerät ist verbunden" });
      o.register.vergessen(id);
      o.protokoll(`Gerät ${id} vergessen von ${person.name}`);
      return json(res, 200, { ok: true });
    }
    if (pfad === "/web/api/schluessel" && req.method === "GET") {
      return json(res, 200, { schluessel: o.register.schluessel().map((s) => ({ ...s, pauseBis: o.verwaltung.bremse.pauseBis(s.fingerabdruck) })) });
    }
    const schluessel = /^\/web\/api\/schluessel\/((?:[0-9a-f]{2}:){15}[0-9a-f]{2})\/(name|pause-aufheben)$/.exec(pfad);
    if (schluessel && req.method === "POST") {
      if (req.headers.origin !== origin || req.headers["x-rosenweg-debug"] !== "1") return json(res, 403, { fehler: "Herkunft" });
      const f = schluessel[1]!;
      if (schluessel[2] === "pause-aufheben") {
        o.verwaltung.bremse.aufheben(f);
        o.protokoll(`Schlüssel ${f}: Pause aufgehoben von ${person.name}`);
        return json(res, 200, { ok: true });
      }
      const name = (await koerper(req))?.name;
      if (typeof name !== "string") return json(res, 400, { fehler: "Name fehlt" });
      const sauber = textSauber(name);
      if (!o.register.schluesselBenennen(f, sauber, person.name || person.email)) return json(res, 404, { fehler: "Schlüssel unbekannt" });
      o.protokoll(`Schlüssel ${f}: Name «${sauber}» von ${person.name}`);
      return json(res, 200, { ok: true });
    }
    if (req.method === "GET" && !pfad.startsWith("/web/api/") && (await statisch(pfad, res))) return;
    json(res, 404, { fehler: "nicht gefunden" });
  }

  const server = createServer((req, res) => {
    anfrage(req, res).catch((f: unknown) => {
      o.protokoll(`HTTP-Fehler ${req.url ?? ""}: ${(f as Error).message}`);
      if (!res.headersSent) json(res, 500, { fehler: "Serverfehler" });
      else res.end();
    });
  });

  server.on("upgrade", (req: IncomingMessage, socket: Duplex, kopf: Buffer) => {
    const pfad = new URL(req.url ?? "/", "http://x").pathname;
    const ablehnen = (status: number, text: string) => {
      socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    if (pfad === "/geraet/tunnel") {
      const auth = req.headers.authorization ?? "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      o.tokenPruefen(token).then(
        (person) => {
          if (!person) return ablehnen(401, "Unauthorized");
          wss.handleUpgrade(req, socket, kopf, (ws: WebSocket) => {
            o.verwaltung.tunnelAnnehmen(ws, person, httpQuelle(req, o.vertrauteProxys));
          });
        },
        (f: unknown) => {
          o.protokoll(`Tunnel: Anmeldeprüfung fehlgeschlagen: ${(f as Error).message}`);
          ablehnen(503, "Service Unavailable");
        },
      );
      return;
    }
    const browser = /^\/web\/geraet\/([a-z2-7]{16})\/adb$/.exec(pfad);
    if (browser && o.anmeldung) {
      const person: WebPerson | null = o.anmeldung.person(req);
      if (!person) return ablehnen(401, "Unauthorized");
      if (req.headers.origin !== origin) return ablehnen(403, "Forbidden");
      const id = browser[1]!;
      if (!o.verwaltung.istVerbunden(id)) return ablehnen(404, "Not Found");
      wss.handleUpgrade(req, socket, kopf, (ws: WebSocket) => {
        const benutzer = `${person.name || person.email} (${o.anmeldung!.gruppeVon(person)})`;
        const sitzung = o.verwaltung.browserSitzung(
          id,
          { senden: (b) => ws.send(b), schliessen: () => ws.close(1000) },
          httpQuelle(req, o.vertrauteProxys),
          benutzer,
        );
        if (!sitzung) return ws.close(1011, "Gerät nicht verbunden");
        ws.on("message", (d, binaer) => {
          if (!binaer) return ws.close(1003, "nur binär");
          sitzung.daten(new Uint8Array(d as Buffer));
        });
        ws.on("close", () => sitzung.ende());
        ws.on("error", () => ws.terminate());
      });
      return;
    }
    ablehnen(404, "Not Found");
  });

  return server;
}
