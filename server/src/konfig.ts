/** Einstellungen aus der Umgebung (/etc/rosenweg-debug/umgebung, siehe ct/). */
export interface Konfig {
  /** Adresse für Tunnel und Web (hinter Traefik). */
  httpAdresse: string;
  httpPort: number;
  /** Adresse, auf der die ADB-Ports lauschen (Vorgabe :: = IPv4 und IPv6). */
  adbAdresse: string;
  /** Bereich der festen ADB-Ports. */
  portVon: number;
  portBis: number;
  /** Öffentliche Adresse der Web-Übersicht (Redirect-URI, Origin-Prüfung), z. B. https://debug.rosenweg4303.ch */
  oeffentlicheUrl: string;
  /** Rechnername für `adb connect <name>:<port>` (nur intern, zeigt direkt auf den CT). */
  adbName: string;
  /** authentik: Aussteller (Issuer) für OIDC. */
  authentikIssuer: string;
  oidcClientId: string;
  oidcClientSecret: string;
  /** Schlüssel für das Sitzungs-Cookie (mind. 32 Zeichen). */
  sitzungSchluessel: string;
  /** Zugelassene Gruppen für die Web-Übersicht (klein geschrieben). */
  gruppen: string[];
  /** Website-API, die Geräte-Token prüft (authentik-Token und Karten-Sitzungen). */
  anmeldungUrl: string;
  /** Frist für die Bewilligung am Gerät in Sekunden. */
  bewilligungFrist: number;
  datenVerzeichnis: string;
  /** Adressen der Edge-Traefik; nur ihnen wird X-Real-Ip/X-Forwarded-For geglaubt. */
  vertrauteProxys: string[];
  /** Verzeichnis der gebauten Web-Seiten (dist/statisch). */
  webVerzeichnis: string;
}

function zahl(name: string, vorgabe: number): number {
  const w = process.env[name];
  if (w === undefined || w === "") return vorgabe;
  const n = Number(w);
  if (!Number.isInteger(n)) throw new Error(`${name} ist keine Zahl: ${w}`);
  return n;
}

function text(name: string, vorgabe: string): string {
  const w = process.env[name];
  return w === undefined || w === "" ? vorgabe : w;
}

export function konfigLesen(webVorgabe = new URL("./statisch/", import.meta.url).pathname): Konfig {
  const k: Konfig = {
    httpAdresse: text("RW_DEBUG_HTTP_ADRESSE", "::"),
    httpPort: zahl("RW_DEBUG_HTTP_PORT", 8080),
    adbAdresse: text("RW_DEBUG_ADB_ADRESSE", "::"),
    portVon: zahl("RW_DEBUG_PORT_VON", 41000),
    portBis: zahl("RW_DEBUG_PORT_BIS", 41999),
    oeffentlicheUrl: text("RW_DEBUG_OEFFENTLICHE_URL", "https://debug.rosenweg4303.ch").replace(/\/+$/, ""),
    adbName: text("RW_DEBUG_ADB_NAME", "debug-adb.rosenweg4303.ch"),
    authentikIssuer: text("RW_DEBUG_AUTHENTIK_ISSUER", "https://auth.rosenweg4303.ch/application/o/rosenweg-debug/"),
    oidcClientId: text("RW_DEBUG_OIDC_CLIENT_ID", ""),
    oidcClientSecret: text("RW_DEBUG_OIDC_CLIENT_SECRET", ""),
    sitzungSchluessel: text("RW_DEBUG_SITZUNG_SCHLUESSEL", ""),
    gruppen: text("RW_DEBUG_GRUPPEN", "technik").split(",").map((g) => g.trim().toLowerCase()).filter(Boolean),
    anmeldungUrl: text("RW_DEBUG_ANMELDUNG_URL", "https://www.rosenweg4303.ch/api/auth/me"),
    bewilligungFrist: zahl("RW_DEBUG_BEWILLIGUNG_FRIST", 30),
    datenVerzeichnis: text("RW_DEBUG_DATEN", "/var/lib/rosenweg-debug"),
    vertrauteProxys: text("RW_DEBUG_PROXYS", "100.64.2.40").split(",").map((a) => a.trim()).filter(Boolean),
    webVerzeichnis: text("RW_DEBUG_WEB", webVorgabe),
  };
  if (k.portVon > k.portBis || k.portVon < 1024 || k.portBis > 65535) {
    throw new Error(`ungültiger Port-Bereich ${k.portVon}–${k.portBis}`);
  }
  if (k.bewilligungFrist < 5 || k.bewilligungFrist > 120) throw new Error("RW_DEBUG_BEWILLIGUNG_FRIST muss 5–120 s sein");
  return k;
}
