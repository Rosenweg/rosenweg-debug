/**
 * Rahmen des Tunnels App ↔ Server (docs/architektur.md, «Tunnel App ↔ Server"):
 * eine binäre WebSocket-Nachricht `Typ u8 | Kanal u32 (BE) | Nutzdaten`.
 * Muss gleich bleiben wie android/app/src/main/kotlin/ch/rosenweg4303/debug/tunnel/Rahmen.kt
 * (gemeinsame Testvektoren in beiden Tests).
 */

export const Typ = {
  OEFFNEN: 0x01,
  OFFEN: 0x02,
  DATEN: 0x03,
  GUTHABEN: 0x04,
  ZU: 0x05,
  ANFRAGE: 0x10,
  ANTWORT: 0x11,
  SITZUNG_ENDE: 0x12,
  HALLO: 0x20,
  WILLKOMMEN: 0x21,
  ZUSTAND: 0x22,
  HERAUSFORDERUNG: 0x23,
} as const;
export type Typ = (typeof Typ)[keyof typeof Typ];

const BEKANNT = new Set<number>(Object.values(Typ));

export const KOPF = 5;
/** Höchstens 256 KiB Nutzdaten je Rahmen. */
export const MAX_DATEN = 256 * 1024;
/** Start-Guthaben je Kanal und Richtung. */
export const START_GUTHABEN = 1024 * 1024;
export const MAX_KANAL = 0xffff_ffff;
/** Kanal 0 ist für Steuerrahmen (HALLO, WILLKOMMEN, ZUSTAND). */
export const STEUERUNG = 0;

export class RahmenFehler extends Error {}

export interface Rahmen {
  typ: Typ;
  kanal: number;
  daten: Uint8Array;
}

function pruefen(r: Rahmen): void {
  if (!Number.isInteger(r.kanal) || r.kanal < 0 || r.kanal > MAX_KANAL) {
    throw new RahmenFehler(`Kanal ausserhalb u32: ${r.kanal}`);
  }
  if (r.daten.length > MAX_DATEN) throw new RahmenFehler(`Nutzdaten zu gross: ${r.daten.length}`);
}

export function kodieren(r: Rahmen): Uint8Array {
  pruefen(r);
  const b = new Uint8Array(KOPF + r.daten.length);
  const v = new DataView(b.buffer);
  v.setUint8(0, r.typ);
  v.setUint32(1, r.kanal, false);
  b.set(r.daten, KOPF);
  return b;
}

export function dekodieren(b: Uint8Array): Rahmen {
  if (b.length < KOPF) throw new RahmenFehler(`Rahmen zu kurz: ${b.length}`);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const code = v.getUint8(0);
  if (!BEKANNT.has(code)) throw new RahmenFehler(`unbekannter Typ 0x${code.toString(16).padStart(2, "0")}`);
  const r: Rahmen = { typ: code as Typ, kanal: v.getUint32(1, false), daten: b.slice(KOPF) };
  pruefen(r);
  return r;
}

export function text(typ: Typ, kanal: number, s: string): Rahmen {
  return { typ, kanal, daten: new TextEncoder().encode(s) };
}

export function guthaben(kanal: number, bytes: number): Rahmen {
  if (!Number.isInteger(bytes) || bytes < 0 || bytes > MAX_KANAL) throw new RahmenFehler("Guthaben ausserhalb u32");
  const d = new Uint8Array(4);
  new DataView(d.buffer).setUint32(0, bytes, false);
  return { typ: Typ.GUTHABEN, kanal, daten: d };
}

/** u32-Wert eines GUTHABEN-Rahmens. */
export function guthabenLesen(r: Rahmen): number {
  if (r.typ !== Typ.GUTHABEN || r.daten.length !== 4) throw new RahmenFehler("kein GUTHABEN-Rahmen");
  return new DataView(r.daten.buffer, r.daten.byteOffset, 4).getUint32(0, false);
}

/** OEFFNEN: u32 Sitzung + UTF-8-Dienstname. */
export function oeffnen(kanal: number, sitzung: number, dienst: string): Rahmen {
  if (!Number.isInteger(sitzung) || sitzung < 1 || sitzung > MAX_KANAL) throw new RahmenFehler("Sitzung ausserhalb u32");
  const d = new TextEncoder().encode(dienst);
  const b = new Uint8Array(4 + d.length);
  new DataView(b.buffer).setUint32(0, sitzung, false);
  b.set(d, 4);
  return { typ: Typ.OEFFNEN, kanal, daten: b };
}

/** Sitzung und Dienstname eines OEFFNEN-Rahmens. */
export function oeffnenLesen(r: Rahmen): { sitzung: number; dienst: string } {
  if (r.typ !== Typ.OEFFNEN || r.daten.length < 5) throw new RahmenFehler("kein OEFFNEN-Rahmen");
  const sitzung = new DataView(r.daten.buffer, r.daten.byteOffset, 4).getUint32(0, false);
  return { sitzung, dienst: new TextDecoder().decode(r.daten.subarray(4)) };
}
