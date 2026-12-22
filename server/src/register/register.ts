import { DatabaseSync } from "node:sqlite";
import type { PortSpeicher } from "./ports.js";
import type { Hallo } from "../tunnel/hallo.js";
import type { Person } from "../tunnel/tunnel.js";

/** Gespeicherte Angaben zu einem Gerät. */
export interface GeraetEintrag {
  geraeteId: string;
  port: number;
  schluessel: string;
  hersteller: string;
  modell: string;
  android: string;
  sdk: number;
  app: string;
  person: string;
  personEmail: string;
  erstmals: number;
  zuletzt: number;
}

/** Schlüssel der Technik (ADB-Port), mit hinterlegtem Namen oder leer. */
export interface AdbSchluesselEintrag {
  fingerabdruck: string;
  kommentar: string;
  name: string;
  benanntVon: string;
  zuletzt: number;
}

const UNBENANNT_MAX = 50;

interface Zeile {
  geraet_id: string;
  port: number;
  schluessel: string;
  hersteller: string;
  modell: string;
  android: string;
  sdk: number;
  app: string;
  person: string;
  person_email: string;
  erstmals: number;
  zuletzt: number;
}

/**
 * Port-Register (SQLite, node:sqlite): Geräte-ID → fester Port und letzte Angaben. Ein Port wird
 * nur durch «vergessen» wieder frei.
 */
export class Register implements PortSpeicher {
  private readonly db: DatabaseSync;

  constructor(pfad: string) {
    this.db = new DatabaseSync(pfad);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS geraete (
        geraet_id TEXT PRIMARY KEY,
        port INTEGER NOT NULL UNIQUE,
        schluessel TEXT NOT NULL DEFAULT '',
        hersteller TEXT NOT NULL DEFAULT '',
        modell TEXT NOT NULL DEFAULT '',
        android TEXT NOT NULL DEFAULT '',
        sdk INTEGER NOT NULL DEFAULT 0,
        app TEXT NOT NULL DEFAULT '',
        person TEXT NOT NULL DEFAULT '',
        person_email TEXT NOT NULL DEFAULT '',
        erstmals INTEGER NOT NULL,
        zuletzt INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS adb_schluessel (
        fingerabdruck TEXT PRIMARY KEY,
        kommentar TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL DEFAULT '',
        benannt_von TEXT NOT NULL DEFAULT '',
        zuletzt INTEGER NOT NULL
      );
    `);
  }

  portVon(geraet: string): number | undefined {
    const z = this.db.prepare("SELECT port FROM geraete WHERE geraet_id = ?").get(geraet) as { port: number } | undefined;
    return z?.port;
  }

  *belegte(): Iterable<number> {
    for (const z of this.db.prepare("SELECT port FROM geraete").all() as { port: number }[]) yield z.port;
  }

  setzen(geraet: string, port: number): void {
    const jetzt = Date.now();
    this.db.prepare("INSERT INTO geraete (geraet_id, port, erstmals, zuletzt) VALUES (?, ?, ?, ?)").run(geraet, port, jetzt, jetzt);
  }

  vergessen(geraet: string): void {
    this.db.prepare("DELETE FROM geraete WHERE geraet_id = ?").run(geraet);
  }

  /** Angaben aus HALLO und Anmeldung speichern (Eintrag muss per portFuer schon bestehen). */
  gesehen(h: Hallo, p: Person): void {
    this.db.prepare(`UPDATE geraete SET schluessel = ?, hersteller = ?, modell = ?, android = ?, sdk = ?, app = ?,
        person = ?, person_email = ?, zuletzt = ? WHERE geraet_id = ?`)
      .run(h.schluessel, h.hersteller, h.modell, h.android, h.sdk, h.app, p.name, p.email, Date.now(), h.geraeteId);
  }

  zuletztJetzt(geraet: string): void {
    this.db.prepare("UPDATE geraete SET zuletzt = ? WHERE geraet_id = ?").run(Date.now(), geraet);
  }

  /** Bekannter Schlüssel der Geräte-ID (gleich der ID, solange niemand SHA-256 bricht). */
  eintrag(geraet: string): GeraetEintrag | undefined {
    const z = this.db.prepare("SELECT * FROM geraete WHERE geraet_id = ?").get(geraet) as Zeile | undefined;
    return z ? umwandeln(z) : undefined;
  }

  alle(): GeraetEintrag[] {
    return (this.db.prepare("SELECT * FROM geraete ORDER BY zuletzt DESC").all() as unknown as Zeile[]).map(umwandeln);
  }

  /** ADB-Schlüssel der Technik hat sich gemeldet (Besitz bewiesen): merken, hinterlegten Namen liefern. */
  schluesselGesehen(fingerabdruck: string, kommentar: string): string | null {
    this.db.prepare(`INSERT INTO adb_schluessel (fingerabdruck, kommentar, zuletzt) VALUES (?, ?, ?)
      ON CONFLICT (fingerabdruck) DO UPDATE SET kommentar = excluded.kommentar, zuletzt = excluded.zuletzt`)
      .run(fingerabdruck, kommentar, Date.now());
    // Unbenannte begrenzen: jeder im Netz kann beliebig viele Schlüssel erzeugen
    this.db.prepare(`DELETE FROM adb_schluessel WHERE name = '' AND fingerabdruck NOT IN
      (SELECT fingerabdruck FROM adb_schluessel WHERE name = '' ORDER BY zuletzt DESC, rowid DESC LIMIT ${UNBENANNT_MAX})`).run();
    const z = this.db.prepare("SELECT name FROM adb_schluessel WHERE fingerabdruck = ?").get(fingerabdruck) as { name: string } | undefined;
    return z?.name || null;
  }

  /** Namen hinterlegen (leer = entfernen); false, wenn der Schlüssel unbekannt ist. */
  schluesselBenennen(fingerabdruck: string, name: string, von: string): boolean {
    return this.db.prepare("UPDATE adb_schluessel SET name = ?, benannt_von = ? WHERE fingerabdruck = ?")
      .run(name, name ? von : "", fingerabdruck).changes > 0;
  }

  schluessel(): AdbSchluesselEintrag[] {
    return this.db.prepare(`SELECT fingerabdruck, kommentar, name, benannt_von AS benanntVon, zuletzt
      FROM adb_schluessel ORDER BY name = '', zuletzt DESC`).all() as unknown as AdbSchluesselEintrag[];
  }

  schliessen(): void {
    this.db.close();
  }
}

function umwandeln(z: Zeile): GeraetEintrag {
  return {
    geraeteId: z.geraet_id,
    port: z.port,
    schluessel: z.schluessel,
    hersteller: z.hersteller,
    modell: z.modell,
    android: z.android,
    sdk: z.sdk,
    app: z.app,
    person: z.person,
    personEmail: z.person_email,
    erstmals: z.erstmals,
    zuletzt: z.zuletzt,
  };
}
