import { constants, createHash, createPublicKey, publicDecrypt, type KeyObject } from "node:crypto";

/**
 * ADB-Schlüssel der Technik: Android-Format (mincrypt RSAPublicKey, Base64) aus `AUTH RSAPUBLICKEY`,
 * Besitznachweis über die vorher gesammelten Signaturen, Fingerabdruck wie Android ihn zeigt.
 */

/** DigestInfo-Präfix für SHA-1 (PKCS#1 v1.5); adb signiert das 20-Byte-Token als SHA-1-Digest. */
export const SHA1_PRAEFIX = Uint8Array.from([0x30, 0x21, 0x30, 0x09, 0x06, 0x05, 0x2b, 0x0e, 0x03, 0x02, 0x1a, 0x05, 0x00, 0x04, 0x14]);
export const TOKEN_LAENGE = 20;

export class SchluesselFehler extends Error {}

export interface AdbSchluessel {
  schluessel: KeyObject;
  /** MD5 der dekodierten Schlüsselbytes, `aa:bb:…` */
  fingerabdruck: string;
  /** Kommentar hinter dem Schlüssel (meist user@host) */
  kommentar: string;
}

function base64url(b: Uint8Array): string {
  return Buffer.from(b).toString("base64url");
}

function ohneFuehrendeNullen(b: Uint8Array): Uint8Array {
  let i = 0;
  while (i < b.length - 1 && b[i] === 0) i++;
  return b.subarray(i);
}

/** Fremder Text für die Anzeige am Gerät: eine Zeile, ohne Steuerzeichen, kurz. */
export function textSauber(t: string, laenge = 60): string {
  return t.replace(/[\p{C}\p{Z}]+/gu, " ").trim().slice(0, laenge);
}

/** Nutzdaten von AUTH RSAPUBLICKEY: `<base64> <kommentar>\0`. */
export function schluesselLesen(daten: Uint8Array): AdbSchluessel {
  let text = Buffer.from(daten).toString("latin1");
  const nul = text.indexOf("\0");
  if (nul >= 0) text = text.slice(0, nul);
  text = text.trim();
  const leer = text.indexOf(" ");
  const b64 = leer >= 0 ? text.slice(0, leer) : text;
  const kommentar = leer >= 0 ? text.slice(leer + 1) : "";
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw new SchluesselFehler("Schlüssel ist kein Base64");
  const roh = Buffer.from(b64, "base64");
  if (roh.length < 12) throw new SchluesselFehler("Schlüssel zu kurz");
  const worte = roh.readUInt32LE(0);
  if (worte < 32 || worte > 256) throw new SchluesselFehler(`ungewöhnliche Schlüssellänge: ${worte * 32} Bit`);
  const erwartet = 4 + 4 + worte * 4 * 2 + 4;
  if (roh.length !== erwartet) throw new SchluesselFehler(`Schlüssel hat ${roh.length} statt ${erwartet} Bytes`);
  const n = Uint8Array.from(roh.subarray(8, 8 + worte * 4)).reverse();
  const e = roh.readUInt32LE(8 + worte * 8);
  const eb = new Uint8Array(4);
  new DataView(eb.buffer).setUint32(0, e, false);
  let schluessel: KeyObject;
  try {
    schluessel = createPublicKey({
      key: { kty: "RSA", n: base64url(ohneFuehrendeNullen(n)), e: base64url(ohneFuehrendeNullen(eb)) },
      format: "jwk",
    });
  } catch (f) {
    throw new SchluesselFehler(`Schlüssel unbrauchbar: ${(f as Error).message}`);
  }
  const md5 = createHash("md5").update(roh).digest();
  const fingerabdruck = [...md5].map((x) => x.toString(16).padStart(2, "0")).join(":");
  return { schluessel, fingerabdruck, kommentar: textSauber(kommentar) };
}

/** Passt die Signatur (AUTH SIGNATURE) zum Token und Schlüssel? */
export function signaturPasst(schluessel: KeyObject, token: Uint8Array, signatur: Uint8Array): boolean {
  if (token.length !== TOKEN_LAENGE) return false;
  let klar: Buffer;
  try {
    klar = publicDecrypt({ key: schluessel, padding: constants.RSA_PKCS1_PADDING }, signatur);
  } catch {
    return false;
  }
  if (klar.length !== SHA1_PRAEFIX.length + TOKEN_LAENGE) return false;
  return Buffer.from(SHA1_PRAEFIX).equals(klar.subarray(0, SHA1_PRAEFIX.length)) &&
    Buffer.from(token).equals(klar.subarray(SHA1_PRAEFIX.length));
}
