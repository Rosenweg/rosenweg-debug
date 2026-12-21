/**
 * ADB-Pakete (Protokoll von adbd, packages/modules/adb/protocol.txt): 24 Byte Kopf
 * `command, arg0, arg1, data_length, data_check, magic` (u32, little endian) + Nutzdaten.
 */

export const Befehl = {
  SYNC: 0x434e5953,
  CNXN: 0x4e584e43,
  AUTH: 0x48545541,
  OPEN: 0x4e45504f,
  OKAY: 0x59414b4f,
  CLSE: 0x45534c43,
  WRTE: 0x45545257,
  STLS: 0x534c5453,
} as const;

export const AuthArt = { TOKEN: 1, SIGNATUR: 2, RSAPUBLICKEY: 3 } as const;

/** Ab dieser Fassung entfällt die Prüfsumme. */
export const VERSION_OHNE_PRUEFSUMME = 0x01000001;
export const VERSION = 0x01000001;
/** Höchste Nutzdatenlänge je Paket (beide Richtungen). */
export const MAX_DATEN = 256 * 1024;
export const KOPF = 24;

const BEKANNT = new Set<number>(Object.values(Befehl));

export interface Paket {
  befehl: number;
  arg0: number;
  arg1: number;
  daten: Uint8Array;
}

export class PaketFehler extends Error {}

export function pruefsumme(d: Uint8Array): number {
  let s = 0;
  for (const b of d) s = (s + b) >>> 0;
  return s;
}

export function kodieren(p: Paket): Uint8Array {
  const b = new Uint8Array(KOPF + p.daten.length);
  const v = new DataView(b.buffer);
  v.setUint32(0, p.befehl >>> 0, true);
  v.setUint32(4, p.arg0 >>> 0, true);
  v.setUint32(8, p.arg1 >>> 0, true);
  v.setUint32(12, p.daten.length, true);
  v.setUint32(16, pruefsumme(p.daten), true);
  v.setUint32(20, (p.befehl ^ 0xffffffff) >>> 0, true);
  b.set(p.daten, KOPF);
  return b;
}

export function befehlName(b: number): string {
  for (const [n, w] of Object.entries(Befehl)) if (w === b) return n;
  return `0x${b.toString(16)}`;
}

/** Liest Pakete aus einem Bytestrom (TCP oder WebSocket). */
export class PaketLeser {
  private puffer = new Uint8Array(0);
  /** Prüfsumme verlangen (Gegenseite mit Fassung < 0x01000001). */
  pruefsummePflicht = false;

  constructor(private readonly maxDaten = MAX_DATEN) {}

  /** Bytes anhängen und alle vollständigen Pakete zurückgeben. Wirft PaketFehler bei kaputtem Kopf. */
  lesen(stueck: Uint8Array): Paket[] {
    if (this.puffer.length === 0) {
      this.puffer = stueck.slice();
    } else {
      const n = new Uint8Array(this.puffer.length + stueck.length);
      n.set(this.puffer);
      n.set(stueck, this.puffer.length);
      this.puffer = n;
    }
    const pakete: Paket[] = [];
    while (this.puffer.length >= KOPF) {
      const v = new DataView(this.puffer.buffer, this.puffer.byteOffset, KOPF);
      const befehl = v.getUint32(0, true);
      const laenge = v.getUint32(12, true);
      const summe = v.getUint32(16, true);
      const magic = v.getUint32(20, true);
      if (magic !== (befehl ^ 0xffffffff) >>> 0) throw new PaketFehler(`falsches magic für ${befehlName(befehl)}`);
      if (!BEKANNT.has(befehl)) throw new PaketFehler(`unbekannter Befehl ${befehlName(befehl)}`);
      if (laenge > this.maxDaten) throw new PaketFehler(`Nutzdaten zu gross: ${laenge}`);
      if (this.puffer.length < KOPF + laenge) break;
      const daten = this.puffer.slice(KOPF, KOPF + laenge);
      if ((this.pruefsummePflicht || summe !== 0) && pruefsumme(daten) !== summe) {
        throw new PaketFehler(`falsche Prüfsumme für ${befehlName(befehl)}`);
      }
      pakete.push({ befehl, arg0: v.getUint32(4, true), arg1: v.getUint32(8, true), daten });
      this.puffer = this.puffer.slice(KOPF + laenge);
    }
    return pakete;
  }
}
