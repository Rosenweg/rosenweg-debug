import { createHash } from "node:crypto";
import type { Person } from "../tunnel/tunnel.js";

/**
 * Prüft das Zugangs-Token der App über die Website (`GET /api/auth/me`, wie die Telefonanlage):
 * gilt für authentik-Token und Karten-Sitzungen (`rw_app_…`). Ergebnis 5 Minuten im Speicher.
 */

const MERKEN_MS = 5 * 60_000;
const MAX_EINTRAEGE = 5000;

export type TokenPruefer = (token: string) => Promise<Person | null>;

export function tokenPruefer(url: string, abruf: typeof fetch = fetch): TokenPruefer {
  const gemerkt = new Map<string, { person: Person | null; bis: number }>();
  return async (token) => {
    if (!token || token.length > 8192) return null;
    const schluessel = createHash("sha256").update(token).digest("hex");
    const jetzt = Date.now();
    const g = gemerkt.get(schluessel);
    if (g && g.bis > jetzt) return g.person;
    const antwort = await abruf(url, {
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    let person: Person | null = null;
    if (antwort.ok) {
      const j = (await antwort.json()) as { user?: { name?: unknown; email?: unknown; groups?: unknown } };
      const u = j.user;
      if (u && (typeof u.name === "string" || typeof u.email === "string")) {
        person = {
          name: typeof u.name === "string" ? u.name : "",
          email: typeof u.email === "string" ? u.email : "",
          gruppen: Array.isArray(u.groups) ? u.groups.filter((x): x is string => typeof x === "string") : [],
        };
      }
    } else if (antwort.status >= 500) {
      // Website gerade nicht erreichbar: nicht merken, Verbindung später erneut
      throw new Error(`Anmeldeprüfung: ${antwort.status}`);
    }
    if (gemerkt.size >= MAX_EINTRAEGE) {
      for (const [k, v] of gemerkt) if (v.bis <= jetzt) gemerkt.delete(k);
      if (gemerkt.size >= MAX_EINTRAEGE) gemerkt.clear();
    }
    gemerkt.set(schluessel, { person, bis: jetzt + MERKEN_MS });
    return person;
  };
}
