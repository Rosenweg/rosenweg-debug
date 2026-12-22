import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { signieren, pruefen } from "../anmeldung/cookie.js";
import { SITZUNG_COOKIE, WebAnmeldung } from "../anmeldung/oidc.js";
import { Register } from "../register/register.js";
import { portFuer } from "../register/ports.js";
import { Verwaltung } from "../verwaltung.js";
import { appErstellen } from "./app.js";

const SCHLUESSEL = "x".repeat(40);
const ORIGIN = "https://debug.example.org";
let basis: string;
let server: Server;
let register: Register;

function cookie(gruppen: string[], bis = Date.now() + 60_000): string {
  return `${SITZUNG_COOKIE}=${encodeURIComponent(signieren(SCHLUESSEL, { name: "Tina Technik", email: "t@example.org", gruppen, bis }))}`;
}

beforeAll(async () => {
  const web = mkdtempSync(join(tmpdir(), "rwdebug-web-"));
  writeFileSync(join(web, "index.html"), "<h1>Liste</h1>");
  writeFileSync(join(web, "rosenweg.css"), "body{}");
  writeFileSync(join(web, "logo-rosenweg-technik.png"), "png");
  register = new Register(":memory:");
  const verwaltung = new Verwaltung({ register, bereich: { von: 42300, bis: 42310 }, adbAdresse: "::", frist: 5, protokoll: () => {} });
  server = appErstellen({
    verwaltung,
    register,
    tokenPruefen: async () => null,
    anmeldung: new WebAnmeldung({ issuer: "https://auth.example.org/", clientId: "c", clientSecret: "s", oeffentlicheUrl: ORIGIN, schluessel: SCHLUESSEL, gruppen: ["technik"] }),
    oeffentlicheUrl: ORIGIN,
    adbName: "debug.example.org",
    webVerzeichnis: web,
    protokoll: () => {},
  });
  await new Promise<void>((a) => server.listen({ port: 0, host: "127.0.0.1" }, a));
  basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((a) => server.close(a));
});

describe("Cookie", () => {
  it("signiert und erkennt Fälschungen", () => {
    const s = signieren("k".repeat(32), { a: 1 });
    expect(pruefen("k".repeat(32), s)).toEqual({ a: 1 });
    expect(pruefen("k".repeat(32), s.replace(/^./, "x"))).toBeNull();
    expect(pruefen("j".repeat(32), s)).toBeNull();
    expect(pruefen("k".repeat(32), "unsinn")).toBeNull();
  });
});

describe("Web-Zugang", () => {
  it("Ablehnung von authentik: klare Seite statt Serverfehler", async () => {
    const vorgang = signieren(SCHLUESSEL, { verifier: "v", state: "s", bis: Date.now() + 60_000 });
    const r = await fetch(`${basis}/anmelden/zurueck?error=invalid_request&state=s`, { headers: { cookie: `rwdebug_anmeldung=${vorgang}` } });
    expect(r.status).toBe(403);
    expect(await r.text()).toContain("invalid_request");
  });

  it("Design-Dateien ohne Anmeldung, Seiten nur mit", async () => {
    expect((await fetch(`${basis}/rosenweg.css`)).status).toBe(200);
    expect((await fetch(`${basis}/logo-rosenweg-technik.png`)).status).toBe(200);
    expect((await fetch(`${basis}/index.html`, { redirect: "manual" })).status).toBe(302);
  });

  it("/gesund ohne Anmeldung", async () => {
    expect((await fetch(`${basis}/gesund`)).status).toBe(200);
  });

  it("Schlüssel benennen: nur angemeldet und mit Herkunft", async () => {
    const f = Array(16).fill("ab").join(":");
    register.schluesselGesehen(f, "claude@th1");
    const url = `${basis}/web/api/schluessel/${f}/name`;
    const kopf = { cookie: cookie(["technik"]), origin: ORIGIN, "x-rosenweg-debug": "1" };
    const body = JSON.stringify({ name: " Claude\n(th1) " });
    expect((await fetch(url, { method: "POST", body, headers: { origin: ORIGIN, "x-rosenweg-debug": "1" } })).status).toBe(401);
    expect((await fetch(url, { method: "POST", body, headers: { ...kopf, origin: "https://boese.example" } })).status).toBe(403);
    expect((await fetch(url, { method: "POST", body: "{}", headers: kopf })).status).toBe(400);
    expect((await fetch(url, { method: "POST", body, headers: kopf })).status).toBe(200);
    const l = (await (await fetch(`${basis}/web/api/schluessel`, { headers: { cookie: cookie(["technik"]) } })).json()) as { schluessel: unknown[] };
    expect(l.schluessel).toMatchObject([{ fingerabdruck: f, name: "Claude (th1)", kommentar: "claude@th1", benanntVon: "Tina Technik", pauseBis: null }]);
  });

  it("nur Gruppe technik, nur gültige Sitzung", async () => {
    expect((await fetch(`${basis}/web/api/geraete`)).status).toBe(401);
    expect((await fetch(`${basis}/web/api/geraete`, { headers: { cookie: cookie(["bewohner"]) } })).status).toBe(401);
    expect((await fetch(`${basis}/web/api/geraete`, { headers: { cookie: cookie(["technik"], Date.now() - 1) } })).status).toBe(401);
    const r = await fetch(`${basis}/`, { redirect: "manual" });
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("/anmelden");
    const ok = await fetch(`${basis}/web/api/geraete`, { headers: { cookie: cookie(["Technik"]) } });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ geraete: [] });
  });

  it("liefert Seiten, aber nichts ausserhalb", async () => {
    const c = { cookie: cookie(["technik"]) };
    expect(await (await fetch(`${basis}/`, { headers: c })).text()).toBe("<h1>Liste</h1>");
    expect((await fetch(`${basis}/..%2F..%2Fetc%2Fpasswd`, { headers: c })).status).toBe(404);
    expect((await fetch(`${basis}/%2e%2e/package.json`, { headers: c })).status).toBe(404);
  });

  it("vergessen nur mit Herkunft und eigenem Kopf", async () => {
    portFuer(register, "abcdefghijklmnop", { von: 42300, bis: 42310 });
    const c = cookie(["technik"]);
    const pfad = `${basis}/web/api/geraete/abcdefghijklmnop/vergessen`;
    expect((await fetch(pfad, { method: "POST", headers: { cookie: c } })).status).toBe(403);
    expect((await fetch(pfad, { method: "POST", headers: { cookie: c, origin: "https://boese.example", "x-rosenweg-debug": "1" } })).status).toBe(403);
    expect((await fetch(pfad, { method: "POST", headers: { cookie: c, origin: ORIGIN, "x-rosenweg-debug": "1" } })).status).toBe(200);
    expect(register.portVon("abcdefghijklmnop")).toBeUndefined();
  });

  it("Browser-ADB nur mit Sitzung, richtiger Herkunft und verbundenem Gerät", async () => {
    const status = (headers: Record<string, string>) =>
      new Promise<number>((auf) => {
        const ws = new WebSocket(`${basis.replace("http", "ws")}/web/geraet/abcdefghijklmnop/adb`, { headers });
        ws.on("unexpected-response", (_q, r) => auf(r.statusCode ?? 0));
        ws.on("open", () => auf(101));
        ws.on("error", () => {});
      });
    expect(await status({ origin: ORIGIN })).toBe(401);
    expect(await status({ origin: "https://boese.example", cookie: cookie(["technik"]) })).toBe(403);
    expect(await status({ origin: ORIGIN, cookie: cookie(["technik"]) })).toBe(404);
  });
});
