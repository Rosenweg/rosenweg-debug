import { randomBytes } from "node:crypto";
import { AuthArt, Befehl, kodieren, MAX_DATEN, PaketLeser, VERSION, VERSION_OHNE_PRUEFSUMME, type Paket } from "./paket.js";
import { schluesselLesen, signaturPasst, TOKEN_LAENGE } from "./schluessel.js";
import type { GeraeteTunnel, TunnelStream } from "../tunnel/tunnel.js";
import { banner } from "../tunnel/hallo.js";
import type { Bremse } from "./bremse.js";

/**
 * ADB gegenüber der Technik (adb über den Geräteport oder Tango im Browser). Spielt adbd bis zur
 * Anmeldung, hält dann an, bis am Gerät erlaubt wurde, und reicht erst danach Streams an den Tunnel
 * weiter (docs/architektur.md, «Verbindung der Technik»). Vor der Bewilligung geht nichts ausser der
 * ANFRAGE an die App.
 */

/** Bytestrom zur Technik (TCP-Socket oder WebSocket). */
export interface Leitung {
  senden(b: Uint8Array): void;
  schliessen(): void;
}

export interface SitzungOptionen {
  leitung: Leitung;
  tunnel: GeraeteTunnel;
  art: "adb" | "bildschirm";
  quelle: string;
  /** Name (Gruppe) aus der Web-Anmeldung, beim TCP-Port null. */
  benutzer: string | null;
  /** Sekunden für die Bewilligung. */
  frist: number;
  /** Bremse gegen Dauer-Anfragen (nur ADB-Port). */
  bremse?: Bremse;
  /** Schlüssel gesehen (Besitz bewiesen): merken und hinterlegten Namen liefern. */
  schluesselName?: (fingerabdruck: string, kommentar: string) => string | null;
  protokoll?: (meldung: string) => void;
}

const HANDSCHLAG_MS = 30_000;
const MAX_SIGNATUREN = 10;
const MAX_STREAMS = 256;

type Zustand = "cnxn" | "auth" | "warten" | "offen" | "zu";

interface Strom {
  /** Stream-ID der Technik (local-id ihrer Seite). */
  fern: number;
  /** Unsere Stream-ID. */
  lokal: number;
  tunnel: TunnelStream;
  /** Daten von der App, die noch als WRTE an die Technik müssen. */
  schlange: Uint8Array[];
  /** Ein WRTE ist unterwegs und wartet auf OKAY. */
  wartetOkay: number;
  offen: boolean;
  /** Die App hat den Stream geschlossen; CLSE, sobald die Schlange leer ist. */
  appZu: boolean;
}

export class AdbSitzung {
  private readonly leser = new PaketLeser(MAX_DATEN);
  private zustand: Zustand = "cnxn";
  private token: Uint8Array = new Uint8Array(0);
  private readonly signaturen: { token: Uint8Array; signatur: Uint8Array }[] = [];
  private technikMaxDaten = 4096;
  private technikVersion = VERSION;
  private sitzung = 0;
  private naechsteId = 1;
  private readonly stroeme = new Map<number, Strom>();
  private readonly handschlag: NodeJS.Timeout;
  private readonly tunnelZu: (grund: string) => void;
  /** Fingerabdruck des ADB-Schlüssels der Technik, sobald bekannt. */
  fingerabdruck: string | null = null;
  private kommentar = "";
  /** Eigene Anfrage ist bei der Bremse als offen gemerkt. */
  private gebremstOffen = false;

  constructor(private readonly o: SitzungOptionen) {
    this.handschlag = setTimeout(() => this.beenden("Anmeldung dauert zu lange"), HANDSCHLAG_MS + o.frist * 1000);
    this.tunnelZu = () => this.beenden("Gerät getrennt");
    o.tunnel.once("zu", this.tunnelZu);
    if (o.tunnel.zu) queueMicrotask(() => this.beenden("Gerät getrennt"));
  }

  get stand(): Zustand {
    return this.zustand;
  }

  /** Bytes von der Technik. */
  daten(b: Uint8Array): void {
    if (this.zustand === "zu") return;
    let pakete: Paket[];
    try {
      pakete = this.leser.lesen(b);
    } catch (f) {
      this.beenden((f as Error).message);
      return;
    }
    for (const p of pakete) {
      if ((this.zustand as Zustand) === "zu") return;
      try {
        this.paket(p);
      } catch (f) {
        this.beenden((f as Error).message);
        return;
      }
    }
  }

  /** Leitung zur Technik ist zu. */
  ende(): void {
    this.beenden("Technik getrennt", false);
  }

  private senden(befehl: number, arg0: number, arg1: number, daten: Uint8Array = new Uint8Array(0)): void {
    this.o.leitung.senden(kodieren({ befehl, arg0, arg1, daten }));
  }

  private neuesToken(): void {
    this.token = randomBytes(TOKEN_LAENGE);
    this.senden(Befehl.AUTH, AuthArt.TOKEN, 0, this.token);
  }

  private paket(p: Paket): void {
    switch (this.zustand) {
      case "cnxn":
        if (p.befehl !== Befehl.CNXN) throw new Error("erst CNXN");
        this.technikVersion = p.arg0;
        this.technikMaxDaten = Math.max(1024, Math.min(p.arg1, MAX_DATEN));
        this.leser.pruefsummePflicht = p.arg0 < VERSION_OHNE_PRUEFSUMME;
        this.zustand = "auth";
        this.neuesToken();
        return;
      case "auth":
        if (p.befehl === Befehl.CNXN) return; // adb wiederholt CNXN manchmal
        if (p.befehl !== Befehl.AUTH) throw new Error("erst AUTH");
        if (p.arg0 === AuthArt.SIGNATUR) {
          if (this.signaturen.length >= MAX_SIGNATUREN) throw new Error("zu viele Signaturen");
          this.signaturen.push({ token: this.token, signatur: p.daten });
          this.neuesToken();
          return;
        }
        if (p.arg0 === AuthArt.RSAPUBLICKEY) {
          const s = schluesselLesen(p.daten);
          if (!this.signaturen.some((x) => signaturPasst(s.schluessel, x.token, x.signatur))) {
            throw new Error("Schlüssel ohne passende Signatur");
          }
          this.fingerabdruck = s.fingerabdruck;
          this.kommentar = s.kommentar;
          this.fragen();
          return;
        }
        throw new Error("unerwartetes AUTH");
      case "warten":
        // bis zur Bewilligung wird nichts weitergereicht
        return;
      case "offen":
        this.offenesPaket(p);
        return;
      default:
        return;
    }
  }

  private get geraet(): string {
    return this.o.tunnel.hallo?.geraeteId ?? "";
  }

  /** Anfrage ist entschieden oder vorbei: der Bremse melden (höchstens einmal). */
  private bremseEnde(pause: boolean): void {
    if (!this.gebremstOffen || !this.fingerabdruck) return;
    this.gebremstOffen = false;
    this.o.bremse?.ende(this.geraet, this.fingerabdruck, pause);
  }

  private fragen(): void {
    const name = this.fingerabdruck ? (this.o.schluesselName?.(this.fingerabdruck, this.kommentar) ?? null) : null;
    const wer = name ?? (this.kommentar || null);
    if (this.o.bremse && this.fingerabdruck) {
      const b = this.o.bremse.beginnen(this.geraet, this.fingerabdruck);
      if (!b.ok) {
        if (b.melden) this.o.protokoll?.(`gebremst: ${wer ?? "?"} ${this.fingerabdruck} von ${this.o.quelle}: ${b.grund}`);
        this.beenden(b.grund, true, false);
        return;
      }
      this.gebremstOffen = true;
    }
    this.zustand = "warten";
    const { sitzung, antwort } = this.o.tunnel.fragen(
      {
        art: this.o.art, quelle: this.o.quelle, fingerabdruck: this.fingerabdruck, benutzer: this.o.benutzer,
        schluesselName: name,
        // im Browser zählt die angemeldete Person, dort heisst jeder Schlüssel gleich
        schluesselKommentar: this.o.benutzer ? null : this.kommentar || null,
      },
      this.o.frist,
    );
    this.sitzung = sitzung;
    this.o.protokoll?.(`Anfrage ${this.o.art} von ${this.o.quelle} (${[wer, this.fingerabdruck ?? this.o.benutzer ?? "?"].filter(Boolean).join(", ")})`);
    void antwort.then((erlaubt) => {
      if (this.zustand !== "warten") return;
      this.bremseEnde(!erlaubt);
      if (!erlaubt) {
        this.o.protokoll?.(`abgelehnt: ${this.o.quelle}`);
        this.beenden("am Gerät abgelehnt");
        return;
      }
      this.o.protokoll?.(`erlaubt: ${this.o.quelle}`);
      clearTimeout(this.handschlag);
      this.zustand = "offen";
      const h = this.o.tunnel.hallo;
      const text = new TextEncoder().encode(h ? banner(h) : "device::features=");
      this.senden(Befehl.CNXN, Math.min(this.technikVersion, VERSION), this.technikMaxDaten, text);
    });
  }

  private offenesPaket(p: Paket): void {
    switch (p.befehl) {
      case Befehl.OPEN: {
        if (this.stroeme.size >= MAX_STREAMS) {
          this.senden(Befehl.CLSE, 0, p.arg0);
          return;
        }
        let dienst = new TextDecoder().decode(p.daten);
        if (dienst.endsWith("\0")) dienst = dienst.slice(0, -1);
        const lokal = this.naechsteId++;
        let tunnel: TunnelStream;
        try {
          tunnel = this.o.tunnel.oeffnen(this.sitzung, dienst);
        } catch {
          this.senden(Befehl.CLSE, 0, p.arg0);
          return;
        }
        const s: Strom = { fern: p.arg0, lokal, tunnel, schlange: [], wartetOkay: 0, offen: false, appZu: false };
        this.stroeme.set(lokal, s);
        tunnel.onDaten = (d) => {
          for (let i = 0; i < d.length; i += this.technikMaxDaten) s.schlange.push(d.subarray(i, i + this.technikMaxDaten));
          this.weiter(s);
        };
        tunnel.onZu = () => {
          if (!this.stroeme.has(lokal)) return;
          // erst die restlichen Daten an die Technik, dann CLSE (siehe weiter)
          s.appZu = true;
          this.weiter(s);
        };
        tunnel.offen.then(
          () => {
            if (!this.stroeme.has(lokal)) return;
            s.offen = true;
            this.senden(Befehl.OKAY, lokal, s.fern);
            this.weiter(s);
          },
          () => {},
        );
        return;
      }
      case Befehl.WRTE: {
        const s = this.stroeme.get(p.arg1);
        if (!s || !s.offen) return;
        // OKAY an die Technik erst, wenn die Daten im Tunnel sind (Guthaben)
        void s.tunnel.senden(p.daten).then(() => {
          if (this.stroeme.has(s.lokal) && this.zustand === "offen") this.senden(Befehl.OKAY, s.lokal, s.fern);
        }, () => {});
        return;
      }
      case Befehl.OKAY: {
        const s = this.stroeme.get(p.arg1);
        if (!s || s.wartetOkay === 0) return;
        s.tunnel.verbraucht(s.wartetOkay);
        s.wartetOkay = 0;
        this.weiter(s);
        return;
      }
      case Befehl.CLSE: {
        const s = this.stroeme.get(p.arg1);
        if (!s) return;
        this.stroeme.delete(s.lokal);
        s.tunnel.schliessen();
        return;
      }
      case Befehl.CNXN:
      case Befehl.AUTH:
        return;
      default:
        throw new Error("unerwartetes Paket");
    }
  }

  /** Nächstes WRTE an die Technik, wenn keines unterwegs ist. */
  private weiter(s: Strom): void {
    if (this.zustand !== "offen" || !this.stroeme.has(s.lokal)) return;
    // ZU vor OFFEN: CLSE ohne eigene ID; nach OFFEN erst, wenn alles an die Technik ging
    const nieOffen = !s.offen && !s.tunnel.geoeffnet;
    if (s.appZu && (nieOffen || (s.offen && s.wartetOkay === 0 && s.schlange.length === 0))) {
      this.stroeme.delete(s.lokal);
      this.senden(Befehl.CLSE, s.offen ? s.lokal : 0, s.fern);
      return;
    }
    if (!s.offen || s.wartetOkay > 0) return;
    const d = s.schlange.shift();
    if (!d) return;
    s.wartetOkay = d.length;
    this.senden(Befehl.WRTE, s.lokal, s.fern, d);
  }

  private beenden(grund: string, leitungSchliessen = true, melden = true): void {
    if (this.zustand === "zu") return;
    // Technik mitten in der Anfrage weg: auch das pausiert. Gerät weg: nicht die Schuld des Schlüssels.
    this.bremseEnde(!this.o.tunnel.zu);
    const warVerbunden = this.sitzung !== 0;
    this.zustand = "zu";
    clearTimeout(this.handschlag);
    this.o.tunnel.off("zu", this.tunnelZu);
    for (const s of this.stroeme.values()) s.tunnel.schliessen("Technik getrennt");
    this.stroeme.clear();
    if (warVerbunden) this.o.tunnel.sitzungBeenden(this.sitzung);
    if (melden) this.o.protokoll?.(`Ende ${this.o.quelle}: ${grund}`);
    if (leitungSchliessen) this.o.leitung.schliessen();
  }
}
