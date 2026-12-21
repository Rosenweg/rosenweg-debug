import { constants, createPrivateKey, generateKeyPairSync, privateEncrypt, sign, type KeyObject } from "node:crypto";
import { connect, type Socket } from "node:net";
import { WebSocket } from "ws";
import { AuthArt, Befehl, kodieren, PaketLeser, VERSION, type Paket } from "../adb/paket.js";
import { SHA1_PRAEFIX } from "../adb/schluessel.js";
import { dekodieren, guthaben, kodieren as rahmenKodieren, oeffnenLesen, text, Typ, type Rahmen } from "../tunnel/rahmen.js";
import { HALLO_ZUSATZ } from "../tunnel/hallo.js";

/** Testhilfen: ADB-Schlüssel im Android-Format, Mini-adb über TCP, Schein-App über WebSocket. */

function bigintAus(b: Uint8Array): bigint {
  return BigInt(`0x${Buffer.from(b).toString("hex") || "0"}`);
}

function leU32(n: bigint, worte: number): Buffer {
  const b = Buffer.alloc(worte * 4);
  let x = n;
  for (let i = 0; i < worte * 4; i++) {
    b[i] = Number(x & 0xffn);
    x >>= 8n;
  }
  return b;
}

/** RSA-Schlüssel im Format von adb (mincrypt RSAPublicKey, Base64). */
export function androidSchluessel(oeffentlich: KeyObject): string {
  const jwk = oeffentlich.export({ format: "jwk" });
  const n = bigintAus(Buffer.from(jwk.n!, "base64url"));
  const e = Number(bigintAus(Buffer.from(jwk.e!, "base64url")));
  const worte = 64;
  const r32 = 1n << 32n;
  // n0inv = -1 / n[0] mod 2^32
  const n0 = n % r32;
  let inv = 1n;
  for (let i = 0; i < 32; i++) inv = (inv * (2n - n0 * inv)) % r32;
  const n0inv = (r32 - inv) % r32;
  const rr = (1n << BigInt(worte * 32 * 2)) % n;
  const kopf = Buffer.alloc(8);
  kopf.writeUInt32LE(worte, 0);
  kopf.writeUInt32LE(Number(n0inv), 4);
  const ende = Buffer.alloc(4);
  ende.writeUInt32LE(e, 0);
  return Buffer.concat([kopf, leU32(n, worte), leU32(rr, worte), ende]).toString("base64");
}

export function adbSignieren(privat: KeyObject, token: Uint8Array): Uint8Array {
  return privateEncrypt({ key: privat, padding: constants.RSA_PKCS1_PADDING }, Buffer.concat([SHA1_PRAEFIX, token]));
}

export function rsaPaar() {
  return generateKeyPairSync("rsa", { modulusLength: 2048, publicExponent: 65537 });
}

/** Wartet auf Ereignisse aus einer Liste. */
class Eingang<T> {
  private liste: T[] = [];
  private wartende: { pruef: (x: T) => boolean; auf: (x: T) => void }[] = [];
  rein(x: T): void {
    const i = this.wartende.findIndex((w) => w.pruef(x));
    if (i >= 0) {
      const [w] = this.wartende.splice(i, 1);
      w!.auf(x);
    } else {
      this.liste.push(x);
    }
  }
  warten(pruef: (x: T) => boolean, ms = 3000): Promise<T> {
    const i = this.liste.findIndex(pruef);
    if (i >= 0) return Promise.resolve(this.liste.splice(i, 1)[0]!);
    return new Promise((auf, ab) => {
      const w = { pruef, auf: (x: T) => { clearTimeout(t); auf(x); } };
      const t = setTimeout(() => {
        this.wartende.splice(this.wartende.indexOf(w), 1);
        ab(new Error("Zeitüberschreitung"));
      }, ms);
      this.wartende.push(w);
    });
  }
  alle(): T[] {
    return [...this.liste];
  }
}

/** Kleiner adb-Client über TCP (wie das adb der Technik). */
export class MiniAdb {
  readonly pakete = new Eingang<Paket>();
  private readonly leser = new PaketLeser();
  private socket!: Socket;
  zu = false;
  readonly geschlossen: Promise<void>;
  private zuAuf!: () => void;

  constructor(private readonly privat: KeyObject, private readonly oeffentlich: KeyObject) {
    this.geschlossen = new Promise((a) => (this.zuAuf = a));
  }

  verbinden(port: number, host = "127.0.0.1"): Promise<void> {
    return new Promise((auf, ab) => {
      this.socket = connect({ port, host }, () => auf());
      this.socket.on("error", ab);
      this.socket.on("data", (d: Buffer) => {
        for (const p of this.leser.lesen(new Uint8Array(d))) this.pakete.rein(p);
      });
      this.socket.on("close", () => {
        this.zu = true;
        this.zuAuf();
      });
    });
  }

  senden(befehl: number, arg0: number, arg1: number, daten: Uint8Array | string = new Uint8Array(0)): void {
    const d = typeof daten === "string" ? new TextEncoder().encode(daten) : daten;
    this.socket.write(kodieren({ befehl, arg0, arg1, daten: d }));
  }

  /** CNXN, Signatur, Schlüssel. Danach wartet der Server auf die Bewilligung. */
  async anmelden(): Promise<void> {
    this.senden(Befehl.CNXN, VERSION, 256 * 1024, "host::features=shell_v2,cmd\0");
    const t1 = await this.pakete.warten((p) => p.befehl === Befehl.AUTH && p.arg0 === AuthArt.TOKEN);
    this.senden(Befehl.AUTH, AuthArt.SIGNATUR, 0, adbSignieren(this.privat, t1.daten));
    await this.pakete.warten((p) => p.befehl === Befehl.AUTH && p.arg0 === AuthArt.TOKEN);
    this.senden(Befehl.AUTH, AuthArt.RSAPUBLICKEY, 0, `${androidSchluessel(this.oeffentlich)} test@rosenweg\0`);
  }

  schliessen(): void {
    this.socket.destroy();
  }
}

/** Schein-App: Tunnel mit ECDSA-Geräteschlüssel; beantwortet OEFFNEN wie adbd (Echo für shell:echo). */
export class ScheinApp {
  readonly rahmen = new Eingang<Rahmen>();
  /** Alle empfangenen Rahmen der Reihe nach. */
  readonly verlauf: Rahmen[] = [];
  ws!: WebSocket;
  readonly privat: KeyObject;
  readonly spki: Buffer;
  /** Sitzungen, die die App erlaubt hat (wie die echte App: OEFFNEN nur dafür). */
  readonly erlaubt = new Set<number>();
  /** Antwort auf ANFRAGE automatisch geben (undefined = keine Antwort). */
  autoAntwort: boolean | undefined;

  constructor(readonly merkmale = ["shell_v2", "cmd", "delayed_ack"]) {
    const paar = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    this.privat = createPrivateKey(paar.privateKey.export({ format: "pem", type: "pkcs8" }));
    this.spki = paar.publicKey.export({ format: "der", type: "spki" });
  }

  verbinden(url: string, token = "gut"): Promise<void> {
    return new Promise((auf, ab) => {
      this.ws = new WebSocket(url, { headers: { authorization: `Bearer ${token}` } });
      this.ws.binaryType = "nodebuffer";
      this.ws.on("unexpected-response", (_q, r) => ab(new Error(`HTTP ${r.statusCode}`)));
      this.ws.on("error", ab);
      this.ws.on("open", () => auf());
      this.ws.on("message", (d: Buffer) => this.empfangen(dekodieren(new Uint8Array(d))));
    });
  }

  senden(r: Rahmen): void {
    this.ws.send(rahmenKodieren(r));
  }

  antworten(sitzung: number, erlaubt: boolean): void {
    if (erlaubt) this.erlaubt.add(sitzung);
    this.senden(text(Typ.ANTWORT, sitzung, JSON.stringify({ erlaubt })));
  }

  private empfangen(r: Rahmen): void {
    this.verlauf.push(r);
    if (r.typ === Typ.HERAUSFORDERUNG) {
      const signatur = sign("sha256", Buffer.concat([r.daten, HALLO_ZUSATZ]), { key: this.privat, dsaEncoding: "der" });
      this.senden(text(Typ.HALLO, 0, JSON.stringify({
        version: 1, schluessel: this.spki.toString("base64"), signatur: signatur.toString("base64"),
        app: "0.2.0", android: "14", sdk: 34, hersteller: "Test", modell: "Schein", produkt: "schein", geraet: "schein",
        adb: "tls", merkmale: this.merkmale,
      })));
    }
    if (r.typ === Typ.ANFRAGE && this.autoAntwort !== undefined) this.antworten(r.kanal, this.autoAntwort);
    if (r.typ === Typ.SITZUNG_ENDE) this.erlaubt.delete(r.kanal);
    if (r.typ === Typ.OEFFNEN) {
      const { sitzung, dienst } = oeffnenLesen(r);
      if (!this.erlaubt.has(sitzung)) {
        this.senden(text(Typ.ZU, r.kanal, "nicht bewilligt"));
      } else if (dienst.startsWith("shell:echo ")) {
        this.senden({ typ: Typ.OFFEN, kanal: r.kanal, daten: new Uint8Array(0) });
        this.senden(text(Typ.DATEN, r.kanal, `${dienst.slice(11)}\n`));
        this.senden(text(Typ.ZU, r.kanal, ""));
      } else if (dienst === "shell:cat") {
        this.senden({ typ: Typ.OFFEN, kanal: r.kanal, daten: new Uint8Array(0) });
      } else {
        this.senden(text(Typ.ZU, r.kanal, "unbekannt"));
      }
    }
    // cat: Daten zurückschicken und Guthaben geben
    if (r.typ === Typ.DATEN) {
      this.senden({ typ: Typ.DATEN, kanal: r.kanal, daten: r.daten });
      this.senden(guthaben(r.kanal, r.daten.length));
    }
    this.rahmen.rein(r);
  }

  schliessen(): void {
    this.ws.close();
  }
}
