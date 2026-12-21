import { createHash, createPublicKey, verify } from "node:crypto";

/**
 * HALLO der App (docs/architektur.md, «Tunnel App ↔ Server»): Geräteschlüssel (ECDSA P-256, SPKI),
 * Signatur über HERAUSFORDERUNG ‖ "rosenweg-debug-hallo", Angaben zum Gerät.
 */

export const HALLO_ZUSATZ = new TextEncoder().encode("rosenweg-debug-hallo");
export const ADB_WEGE = ["tls", "5555", "keiner"] as const;
export type AdbWeg = (typeof ADB_WEGE)[number];

export interface Hallo {
  geraeteId: string;
  schluessel: string;
  app: string;
  android: string;
  sdk: number;
  hersteller: string;
  modell: string;
  produkt: string;
  geraet: string;
  adb: AdbWeg;
  merkmale: string[];
}

export class HalloFehler extends Error {}

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

/** Base32 nach RFC 4648, klein, ohne '='. */
export function base32(b: Uint8Array): string {
  let bits = 0;
  let wert = 0;
  let aus = "";
  for (const byte of b) {
    wert = (wert << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      aus += BASE32[(wert >>> (bits - 5)) & 31];
      bits -= 5;
    }
    wert &= (1 << bits) - 1;
  }
  if (bits > 0) aus += BASE32[(wert << (5 - bits)) & 31];
  return aus;
}

/** Geräte-ID: erste 16 Zeichen von Base32(SHA-256(SPKI)). */
export function geraeteId(spki: Uint8Array): string {
  return base32(createHash("sha256").update(spki).digest()).slice(0, 16);
}

function textFeld(o: Record<string, unknown>, name: string, max = 100): string {
  const w = o[name];
  if (w === undefined || w === null) return "";
  if (typeof w !== "string") throw new HalloFehler(`${name} ist kein Text`);
  return w.slice(0, max);
}

/** HALLO prüfen; wirft HalloFehler. */
export function halloPruefen(herausforderung: Uint8Array, daten: Uint8Array): Hallo {
  let o: unknown;
  try {
    o = JSON.parse(new TextDecoder().decode(daten));
  } catch {
    throw new HalloFehler("HALLO ist kein JSON");
  }
  if (typeof o !== "object" || o === null || Array.isArray(o)) throw new HalloFehler("HALLO ist kein Objekt");
  const h = o as Record<string, unknown>;
  if (h.version !== 1) throw new HalloFehler(`unbekannte HALLO-Fassung ${String(h.version)}`);
  if (typeof h.schluessel !== "string" || typeof h.signatur !== "string") throw new HalloFehler("Schlüssel oder Signatur fehlt");
  const spki = Buffer.from(h.schluessel, "base64");
  let schluessel;
  try {
    schluessel = createPublicKey({ key: spki, format: "der", type: "spki" });
  } catch {
    throw new HalloFehler("Schlüssel unlesbar");
  }
  if (schluessel.asymmetricKeyType !== "ec" || schluessel.asymmetricKeyDetails?.namedCurve !== "prime256v1") {
    throw new HalloFehler("Schlüssel ist nicht ECDSA P-256");
  }
  const signiert = Buffer.concat([herausforderung, HALLO_ZUSATZ]);
  if (!verify("sha256", signiert, { key: schluessel, dsaEncoding: "der" }, Buffer.from(h.signatur, "base64"))) {
    throw new HalloFehler("Signatur passt nicht");
  }
  const adb = textFeld(h, "adb", 10);
  if (!(ADB_WEGE as readonly string[]).includes(adb)) throw new HalloFehler(`unbekannter ADB-Weg ${adb}`);
  const merkmale = Array.isArray(h.merkmale)
    ? h.merkmale.filter((m): m is string => typeof m === "string" && /^[a-z0-9_]{1,40}$/.test(m)).slice(0, 64)
    : [];
  const sdk = typeof h.sdk === "number" && Number.isInteger(h.sdk) ? h.sdk : 0;
  return {
    geraeteId: geraeteId(spki),
    schluessel: spki.toString("base64"),
    app: textFeld(h, "app", 30),
    android: textFeld(h, "android", 20),
    sdk,
    hersteller: textFeld(h, "hersteller"),
    modell: textFeld(h, "modell"),
    produkt: textFeld(h, "produkt"),
    geraet: textFeld(h, "geraet"),
    adb: adb as AdbWeg,
    merkmale,
  };
}

/** Banner für CNXN an die Technik (ohne delayed_ack: jeder Abschnitt hat seine eigene Flusssteuerung). */
export function banner(h: Hallo): string {
  const sauber = (s: string) => s.replace(/[;:=\0]/g, "_");
  const merkmale = h.merkmale.filter((m) => m !== "delayed_ack");
  return `device::ro.product.name=${sauber(h.produkt)};ro.product.model=${sauber(h.modell)};ro.product.device=${sauber(h.geraet)};features=${merkmale.join(",")}`;
}
