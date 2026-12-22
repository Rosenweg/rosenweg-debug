import { createServer, type Server, type Socket } from "node:net";
import type { WebSocket } from "ws";
import { AdbSitzung, type Leitung } from "./adb/sitzung.js";
import { Bremse } from "./adb/bremse.js";
import { portFuer, type Bereich } from "./register/ports.js";
import type { Register } from "./register/register.js";
import { GeraeteTunnel, type Person } from "./tunnel/tunnel.js";
import type { Hallo } from "./tunnel/hallo.js";

/**
 * Verbundene Geräte: je Gerät der aktuelle Tunnel und der ADB-Port, der nur offen ist, solange das
 * Gerät verbunden ist. Ein neuer Tunnel derselben Geräte-ID ersetzt den alten.
 */

export interface VerwaltungOptionen {
  register: Register;
  bereich: Bereich;
  adbAdresse: string;
  frist: number;
  protokoll: (meldung: string) => void;
  /** Bremse gegen Dauer-Anfragen (Vorgabe: 5 Minuten). */
  bremse?: Bremse;
}

interface Verbunden {
  tunnel: GeraeteTunnel;
  port: number;
  server: Server;
  sockets: Set<Socket>;
  seit: number;
}

/** Quelle als `ip:port` bzw. `[ipv6]:port`; IPv4-in-IPv6 wird zu IPv4. */
export function quelleText(adresse: string | undefined, port: number | undefined): string {
  let a = adresse ?? "?";
  if (a.startsWith("::ffff:") && a.includes(".")) a = a.slice(7);
  return a.includes(":") ? `[${a}]:${port ?? 0}` : `${a}:${port ?? 0}`;
}

export class Verwaltung {
  private readonly verbunden = new Map<string, Verbunden>();

  readonly bremse: Bremse;

  constructor(private readonly o: VerwaltungOptionen) {
    this.bremse = o.bremse ?? new Bremse();
  }

  /** Neuer, angemeldeter Tunnel (WebSocket offen, Token geprüft). */
  tunnelAnnehmen(ws: WebSocket, person: Person, quelle: string): GeraeteTunnel {
    const t = new GeraeteTunnel(ws, person, quelle);
    t.once("hallo", (h: Hallo) => {
      void this.angemeldet(t, h).catch((f: unknown) => {
        this.o.protokoll(`Gerät ${h.geraeteId}: ${(f as Error).message}`);
        t.schliessen(1011, "Port nicht verfügbar");
      });
    });
    return t;
  }

  private async angemeldet(t: GeraeteTunnel, h: Hallo): Promise<void> {
    const port = portFuer(this.o.register, h.geraeteId, this.o.bereich);
    this.o.register.gesehen(h, t.person);
    const alt = this.verbunden.get(h.geraeteId);
    if (alt) {
      this.o.protokoll(`Gerät ${h.geraeteId}: neuer Tunnel ersetzt den alten`);
      alt.tunnel.removeAllListeners("zu");
      alt.tunnel.schliessen(4000, "ersetzt");
      // Port bleibt offen, nur die Sitzungen des alten Tunnels enden
      for (const s of alt.sockets) s.destroy();
      alt.sockets.clear();
      alt.tunnel = t;
      alt.seit = Date.now();
    } else {
      const v: Verbunden = { tunnel: t, port, server: createServer(), sockets: new Set(), seit: Date.now() };
      v.server.on("connection", (s) => this.technik(v, s));
      await new Promise<void>((auf, ab) => {
        v.server.once("error", ab);
        v.server.listen({ port, host: this.o.adbAdresse, ipv6Only: false }, () => {
          v.server.off("error", ab);
          auf();
        });
      });
      v.server.on("error", (f) => this.o.protokoll(`Port ${port}: ${f.message}`));
      this.verbunden.set(h.geraeteId, v);
    }
    t.once("zu", (grund: string) => this.getrennt(h.geraeteId, t, grund));
    if (t.zu) {
      this.getrennt(h.geraeteId, t, "Tunnel schon zu");
      return;
    }
    t.willkommen(port);
    this.o.protokoll(`Gerät ${h.geraeteId} (${h.hersteller} ${h.modell}, Android ${h.android}, ${t.person.name}) verbunden, Port ${port}, ADB ${h.adb}`);
  }

  private getrennt(id: string, t: GeraeteTunnel, grund: string): void {
    const v = this.verbunden.get(id);
    if (!v || v.tunnel !== t) return;
    this.verbunden.delete(id);
    for (const s of v.sockets) s.destroy();
    v.server.close();
    this.o.register.zuletztJetzt(id);
    this.o.protokoll(`Gerät ${id} getrennt (${grund}), Port ${v.port} zu`);
  }

  private technik(v: Verbunden, socket: Socket): void {
    socket.setNoDelay(true);
    v.sockets.add(socket);
    const leitung: Leitung = { senden: (b) => socket.write(b), schliessen: () => socket.destroy() };
    const sitzung = new AdbSitzung({
      leitung,
      tunnel: v.tunnel,
      art: "adb",
      quelle: quelleText(socket.remoteAddress, socket.remotePort),
      benutzer: null,
      frist: this.o.frist,
      bremse: this.bremse,
      schluesselName: (f, k) => this.o.register.schluesselGesehen(f, k),
      protokoll: this.o.protokoll,
    });
    socket.on("data", (d: Buffer) => sitzung.daten(new Uint8Array(d)));
    socket.on("close", () => {
      v.sockets.delete(socket);
      sitzung.ende();
    });
    socket.on("error", () => socket.destroy());
  }

  /** Browser-ADB (Bildschirm) für ein verbundenes Gerät; null, wenn das Gerät nicht verbunden ist. */
  browserSitzung(id: string, leitung: Leitung, quelle: string, benutzer: string): AdbSitzung | null {
    const v = this.verbunden.get(id);
    if (!v) return null;
    return new AdbSitzung({ leitung, tunnel: v.tunnel, art: "bildschirm", quelle, benutzer, frist: this.o.frist, protokoll: this.o.protokoll });
  }

  istVerbunden(id: string): boolean {
    return this.verbunden.has(id);
  }

  stand(id: string): { verbunden: boolean; adb?: string; seit?: number; quelle?: string } {
    const v = this.verbunden.get(id);
    if (!v) return { verbunden: false };
    return { verbunden: true, adb: v.tunnel.hallo?.adb ?? "keiner", seit: v.seit, quelle: v.tunnel.quelle };
  }

  alleSchliessen(): void {
    for (const [id, v] of this.verbunden) {
      v.tunnel.schliessen(1001, "Server wird beendet");
      this.getrennt(id, v.tunnel, "Server wird beendet");
    }
  }
}
