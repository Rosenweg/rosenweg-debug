/** Einstellungen aus der Umgebung (/etc/rosenweg-debug/umgebung, siehe ct/). */
export interface Konfig {
  /** Adresse für Tunnel und Web (hinter Traefik). */
  httpAdresse: string;
  httpPort: number;
  /** Bereich der festen ADB-Ports. */
  portVon: number;
  portBis: number;
  /** authentik: Aussteller (Issuer) für OIDC und Token-Prüfung. */
  authentikIssuer: string;
  /** Zugelassene Gruppen für die Web-Übersicht. */
  gruppen: string[];
  /** Frist für die Bewilligung am Gerät in Sekunden. */
  bewilligungFrist: number;
  datenVerzeichnis: string;
}

function zahl(name: string, vorgabe: number): number {
  const w = process.env[name];
  if (w === undefined || w === "") return vorgabe;
  const n = Number(w);
  if (!Number.isInteger(n)) throw new Error(`${name} ist keine Zahl: ${w}`);
  return n;
}

export function konfigLesen(): Konfig {
  const k: Konfig = {
    httpAdresse: process.env.RW_DEBUG_HTTP_ADRESSE ?? "::",
    httpPort: zahl("RW_DEBUG_HTTP_PORT", 8080),
    portVon: zahl("RW_DEBUG_PORT_VON", 41000),
    portBis: zahl("RW_DEBUG_PORT_BIS", 41999),
    authentikIssuer: process.env.RW_DEBUG_AUTHENTIK_ISSUER ?? "https://auth.rosenweg4303.ch/application/o/rosenweg-debug/",
    gruppen: (process.env.RW_DEBUG_GRUPPEN ?? "technik").split(",").map((g) => g.trim()).filter(Boolean),
    bewilligungFrist: zahl("RW_DEBUG_BEWILLIGUNG_FRIST", 30),
    datenVerzeichnis: process.env.RW_DEBUG_DATEN ?? "/var/lib/rosenweg-debug",
  };
  if (k.portVon > k.portBis || k.portVon < 1024 || k.portBis > 65535) {
    throw new Error(`ungültiger Port-Bereich ${k.portVon}–${k.portBis}`);
  }
  return k;
}
