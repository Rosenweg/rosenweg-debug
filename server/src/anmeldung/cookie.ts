import { createHmac, timingSafeEqual } from "node:crypto";

/** Signierte Cookies (HMAC-SHA256): `<base64url(json)>.<base64url(hmac)>`. */

export function signieren(schluessel: string, wert: unknown): string {
  const nutz = Buffer.from(JSON.stringify(wert)).toString("base64url");
  const mac = createHmac("sha256", schluessel).update(nutz).digest("base64url");
  return `${nutz}.${mac}`;
}

export function pruefen<T>(schluessel: string, text: string | undefined): T | null {
  if (!text) return null;
  const punkt = text.indexOf(".");
  if (punkt <= 0) return null;
  const nutz = text.slice(0, punkt);
  const mac = Buffer.from(text.slice(punkt + 1), "base64url");
  const soll = createHmac("sha256", schluessel).update(nutz).digest();
  if (mac.length !== soll.length || !timingSafeEqual(mac, soll)) return null;
  try {
    return JSON.parse(Buffer.from(nutz, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

export function cookiesLesen(kopf: string | undefined): Map<string, string> {
  const m = new Map<string, string>();
  for (const teil of (kopf ?? "").split(";")) {
    const gleich = teil.indexOf("=");
    if (gleich <= 0) continue;
    const name = teil.slice(0, gleich).trim();
    const wert = teil.slice(gleich + 1).trim();
    try {
      m.set(name, decodeURIComponent(wert));
    } catch {
      /* kaputtes Cookie übergehen */
    }
  }
  return m;
}

export function cookieSetzen(name: string, wert: string, o: { sicher: boolean; maxAlter?: number; pfad?: string }): string {
  const teile = [`${name}=${encodeURIComponent(wert)}`, `Path=${o.pfad ?? "/"}`, "HttpOnly", "SameSite=Lax"];
  if (o.sicher) teile.push("Secure");
  if (o.maxAlter !== undefined) teile.push(`Max-Age=${o.maxAlter}`);
  return teile.join("; ");
}
