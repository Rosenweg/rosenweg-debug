import { EventEmitter } from "node:events";
import { randomBytes } from "node:crypto";
import type { WebSocket } from "ws";
import {
  dekodieren, guthaben, guthabenLesen, kodieren, MAX_DATEN, oeffnen, START_GUTHABEN, STEUERUNG, text, Typ,
  type Rahmen,
} from "./rahmen.js";
import { halloPruefen, type Hallo } from "./hallo.js";

/**
 * Ein Tunnel zu einer App (docs/architektur.md, «Tunnel App ↔ Server»): HERAUSFORDERUNG/HALLO,
 * Sitzungen (Bewilligung am Gerät) und Streams mit Guthaben-Flusssteuerung.
 */

export interface Person {
  name: string;
  email: string;
  gruppen: string[];
}

export interface Anfrage {
  art: "adb" | "bildschirm";
  quelle: string;
  fingerabdruck: string | null;
  benutzer: string | null;
  /** Am Server hinterlegter Name des Schlüssels (verlässlich), sonst null. */
  schluesselName: string | null;
  /** Kommentar im Schlüssel, meist user@host (frei wählbar, kein Beweis), sonst null. */
  schluesselKommentar: string | null;
}

const PING_MS = 20_000;
const TOT_MS = 60_000;
const HALLO_MS = 10_000;

/** Ein ADB-Stream über den Tunnel (Server-Seite). */
export class TunnelStream {
  /** Wie viele Bytes wir der App noch schicken dürfen. */
  private guthabenRaus = START_GUTHABEN;
  private schlange: { daten: Uint8Array; fertig: () => void }[] = [];
  private zu = false;
  private offenErledigt = false;
  /** OFFEN von der App ist gekommen. */
  geoeffnet = false;
  private offenAuf!: () => void;
  private offenAb!: (f: Error) => void;
  /** Erfüllt, wenn adbd den Stream angenommen hat (OFFEN); abgelehnt bei ZU vorher. */
  readonly offen: Promise<void>;
  /** Daten von der App (adbd). Nach Weitergabe `verbraucht(n)` aufrufen. */
  onDaten: (d: Uint8Array) => void = () => {};
  /** Stream ist zu (von der App oder vom Tunnel). */
  onZu: (grund: string) => void = () => {};

  constructor(private readonly tunnel: GeraeteTunnel, readonly kanal: number, readonly sitzung: number) {
    this.offen = new Promise((auf, ab) => {
      this.offenAuf = auf;
      this.offenAb = ab;
    });
    this.offen.catch(() => {});
  }

  /** Daten an die App; erfüllt, sobald alles im Tunnel ist (also Guthaben da war). */
  senden(d: Uint8Array): Promise<void> {
    if (this.zu) return Promise.reject(new Error("Stream ist zu"));
    return new Promise((fertig) => {
      this.schlange.push({ daten: d, fertig });
      this.schieben();
    });
  }

  /** Wir haben n Bytes der App weitergegeben: Guthaben zurück. */
  verbraucht(n: number): void {
    if (!this.zu && n > 0) this.tunnel.rahmenSenden(guthaben(this.kanal, n));
  }

  schliessen(grund = ""): void {
    if (this.zu) return;
    this.tunnel.rahmenSenden(text(Typ.ZU, this.kanal, grund));
    this.beenden(grund);
  }

  /** @internal */
  rahmen(r: Rahmen): void {
    switch (r.typ) {
      case Typ.OFFEN:
        if (!this.offenErledigt) {
          this.geoeffnet = true;
          this.offenErledigt = true;
          this.offenAuf();
        }
        break;
      case Typ.DATEN:
        if (r.daten.length > 0) this.onDaten(r.daten);
        break;
      case Typ.GUTHABEN:
        this.guthabenRaus += guthabenLesen(r);
        this.schieben();
        break;
      case Typ.ZU:
        this.beenden(new TextDecoder().decode(r.daten));
        break;
      default:
        break;
    }
  }

  /** @internal Stream endet ohne ZU an die App (Tunnel weg oder ZU empfangen). */
  beenden(grund: string): void {
    if (this.zu) return;
    this.zu = true;
    this.tunnel.streamWeg(this.kanal);
    if (!this.offenErledigt) {
      this.offenErledigt = true;
      this.offenAb(new Error(grund || "abgelehnt"));
    }
    for (const s of this.schlange) s.fertig();
    this.schlange = [];
    this.onZu(grund);
  }

  private schieben(): void {
    while (!this.zu && this.schlange.length > 0 && this.guthabenRaus > 0) {
      const kopf = this.schlange[0]!;
      const n = Math.min(kopf.daten.length, this.guthabenRaus, MAX_DATEN);
      this.tunnel.rahmenSenden({ typ: Typ.DATEN, kanal: this.kanal, daten: kopf.daten.subarray(0, n) });
      this.guthabenRaus -= n;
      if (n === kopf.daten.length) {
        this.schlange.shift();
        kopf.fertig();
      } else {
        kopf.daten = kopf.daten.subarray(n);
      }
    }
  }
}

interface Sitzung {
  erlaubt: boolean;
  beendet: boolean;
  antwort?: ((erlaubt: boolean) => void) | undefined;
  frist?: NodeJS.Timeout | undefined;
}

/**
 * Events: "hallo" (Hallo), "zustand" (adb-Weg), "zu" (grund).
 */
export class GeraeteTunnel extends EventEmitter {
  readonly herausforderung = randomBytes(32);
  hallo: Hallo | undefined;
  private naechsterKanal = 1;
  private readonly streams = new Map<number, TunnelStream>();
  private readonly sitzungen = new Map<number, Sitzung>();
  private zuletztLebend = Date.now();
  private readonly pinger: NodeJS.Timeout;
  private readonly halloFrist: NodeJS.Timeout;
  private istZu = false;

  constructor(private readonly ws: WebSocket, readonly person: Person, readonly quelle: string) {
    super();
    ws.binaryType = "nodebuffer";
    ws.on("message", (d, binaer) => {
      this.zuletztLebend = Date.now();
      if (!binaer) return this.schliessen(1003, "nur binäre Rahmen");
      try {
        this.empfangen(dekodieren(new Uint8Array(d as Buffer)));
      } catch (f) {
        this.schliessen(1002, (f as Error).message);
      }
    });
    ws.on("pong", () => (this.zuletztLebend = Date.now()));
    ws.on("close", () => this.aufraeumen("Tunnel getrennt"));
    ws.on("error", () => this.aufraeumen("Tunnel-Fehler"));
    this.pinger = setInterval(() => {
      if (Date.now() - this.zuletztLebend > TOT_MS) {
        ws.terminate();
        this.aufraeumen("keine Antwort auf Ping");
      } else {
        ws.ping();
      }
    }, PING_MS);
    this.halloFrist = setTimeout(() => {
      if (!this.hallo) this.schliessen(1008, "kein HALLO");
    }, HALLO_MS);
    this.rahmenSenden({ typ: Typ.HERAUSFORDERUNG, kanal: STEUERUNG, daten: this.herausforderung });
  }

  get zu(): boolean {
    return this.istZu;
  }

  willkommen(port: number): void {
    this.rahmenSenden(text(Typ.WILLKOMMEN, STEUERUNG, JSON.stringify({ port, geraeteId: this.hallo?.geraeteId, zeit: Date.now() })));
  }

  /**
   * Bewilligung am Gerät erfragen. Liefert die Sitzungsnummer und eine Antwort, die nach `frist`
   * Sekunden ohne Antwort false ist (dann auch SITZUNG_ENDE).
   */
  fragen(anfrage: Anfrage, frist: number): { sitzung: number; antwort: Promise<boolean> } {
    const sitzung = this.naechsterKanal++;
    const s: Sitzung = { erlaubt: false, beendet: false };
    this.sitzungen.set(sitzung, s);
    const antwort = new Promise<boolean>((auf) => {
      if (this.istZu) return auf(false);
      s.antwort = (erlaubt) => {
        if (s.frist) clearTimeout(s.frist);
        s.antwort = undefined;
        s.erlaubt = erlaubt && !s.beendet;
        if (!s.erlaubt) this.sitzungBeenden(sitzung);
        auf(s.erlaubt);
      };
      s.frist = setTimeout(() => s.antwort?.(false), frist * 1000);
      this.rahmenSenden(text(Typ.ANFRAGE, sitzung, JSON.stringify({ ...anfrage, frist })));
    });
    return { sitzung, antwort };
  }

  sitzungBeenden(sitzung: number): void {
    const s = this.sitzungen.get(sitzung);
    if (!s || s.beendet) return;
    s.beendet = true;
    s.antwort?.(false);
    for (const st of [...this.streams.values()]) if (st.sitzung === sitzung) st.schliessen("Sitzung zu Ende");
    this.rahmenSenden({ typ: Typ.SITZUNG_ENDE, kanal: sitzung, daten: new Uint8Array(0) });
    this.sitzungen.delete(sitzung);
  }

  /** Stream öffnen – nur für eine erlaubte, laufende Sitzung. */
  oeffnen(sitzung: number, dienst: string): TunnelStream {
    const s = this.sitzungen.get(sitzung);
    if (!s || !s.erlaubt || s.beendet) throw new Error("Sitzung nicht bewilligt");
    if (this.istZu) throw new Error("Tunnel ist zu");
    const kanal = this.naechsterKanal++;
    const st = new TunnelStream(this, kanal, sitzung);
    this.streams.set(kanal, st);
    this.rahmenSenden(oeffnen(kanal, sitzung, dienst));
    return st;
  }

  schliessen(code = 1000, grund = ""): void {
    if (this.ws.readyState === this.ws.OPEN || this.ws.readyState === this.ws.CONNECTING) this.ws.close(code, grund.slice(0, 120));
    this.aufraeumen(grund || "geschlossen");
  }

  /** @internal */
  rahmenSenden(r: Rahmen): void {
    if (this.istZu || this.ws.readyState !== this.ws.OPEN) return;
    this.ws.send(kodieren(r));
  }

  /** @internal */
  streamWeg(kanal: number): void {
    this.streams.delete(kanal);
  }

  private empfangen(r: Rahmen): void {
    if (!this.hallo) {
      if (r.typ !== Typ.HALLO) throw new Error("erst HALLO");
      this.hallo = halloPruefen(this.herausforderung, r.daten);
      clearTimeout(this.halloFrist);
      this.emit("hallo", this.hallo);
      return;
    }
    switch (r.typ) {
      case Typ.ANTWORT: {
        const s = this.sitzungen.get(r.kanal);
        if (!s?.antwort) return;
        let erlaubt = false;
        try {
          erlaubt = (JSON.parse(new TextDecoder().decode(r.daten)) as { erlaubt?: unknown }).erlaubt === true;
        } catch {
          erlaubt = false;
        }
        s.antwort(erlaubt);
        return;
      }
      case Typ.ZUSTAND: {
        try {
          const z = JSON.parse(new TextDecoder().decode(r.daten)) as { adb?: unknown };
          if (z.adb === "tls" || z.adb === "5555" || z.adb === "keiner") {
            this.hallo.adb = z.adb;
            this.emit("zustand", z.adb);
          }
        } catch {
          /* kaputter ZUSTAND: übergehen */
        }
        return;
      }
      case Typ.OFFEN:
      case Typ.DATEN:
      case Typ.GUTHABEN:
      case Typ.ZU:
        this.streams.get(r.kanal)?.rahmen(r);
        return;
      default:
        throw new Error(`unerwarteter Rahmen 0x${r.typ.toString(16)}`);
    }
  }

  private aufraeumen(grund: string): void {
    if (this.istZu) return;
    this.istZu = true;
    clearInterval(this.pinger);
    clearTimeout(this.halloFrist);
    for (const st of [...this.streams.values()]) st.beenden(grund);
    for (const s of this.sitzungen.values()) {
      s.beendet = true;
      s.antwort?.(false);
    }
    this.sitzungen.clear();
    this.emit("zu", grund);
  }
}
