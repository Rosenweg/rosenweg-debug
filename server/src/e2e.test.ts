import { randomBytes } from "node:crypto";
import { connect } from "node:net";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Befehl, kodieren } from "./adb/paket.js";
import { Register } from "./register/register.js";
import { Verwaltung } from "./verwaltung.js";
import { appErstellen } from "./web/app.js";
import { MiniAdb, rsaPaar, ScheinApp } from "./test/hilfe.js";
import { Typ } from "./tunnel/rahmen.js";
import { geraeteId } from "./tunnel/hallo.js";

/**
 * Ende zu Ende: Schein-App über WebSocket, Mini-adb über TCP. Kernregel: ohne Bewilligung am Gerät
 * kommt nichts beim Gerät an (kein OEFFNEN), danach laufen Streams hin und zurück.
 */

const FRIST = 1;
let server: Server;
let tunnelUrl: string;
let register: Register;
let verwaltung: Verwaltung;
const meldungen: string[] = [];
const paar = rsaPaar();

async function geraetVerbinden(app = new ScheinApp()): Promise<{ app: ScheinApp; port: number }> {
  await app.verbinden(tunnelUrl);
  const w = await app.rahmen.warten((r) => r.typ === Typ.WILLKOMMEN);
  const { port, geraeteId: id } = JSON.parse(new TextDecoder().decode(w.daten)) as { port: number; geraeteId: string };
  expect(id).toBe(geraeteId(app.spki));
  return { app, port };
}

async function warten(ms: number) {
  await new Promise((a) => setTimeout(a, ms));
}

beforeAll(async () => {
  register = new Register(":memory:");
  verwaltung = new Verwaltung({ register, bereich: { von: 42100, bis: 42120 }, adbAdresse: "::", frist: FRIST, protokoll: (m) => meldungen.push(m) });
  server = appErstellen({
    verwaltung,
    register,
    tokenPruefen: async (t) => (t === "gut" ? { name: "Erika Muster", email: "erika@example.org", gruppen: ["bewohner"] } : null),
    anmeldung: null,
    oeffentlicheUrl: "https://debug.example.org",
    adbName: "debug.example.org",
    webVerzeichnis: "/nirgends",
    protokoll: (m) => meldungen.push(m),
  });
  await new Promise<void>((a) => server.listen({ port: 0, host: "::", ipv6Only: false }, a));
  tunnelUrl = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/geraet/tunnel`;
});

afterAll(async () => {
  verwaltung.alleSchliessen();
  await new Promise((a) => server.close(a));
  register.schliessen();
});

describe("Tunnel und ADB-Port", () => {
  it("lehnt falsches Token ab", async () => {
    await expect(new ScheinApp().verbinden(tunnelUrl, "falsch")).rejects.toThrow("401");
  });

  it("reicht ohne Bewilligung nichts weiter und schliesst nach der Frist", async () => {
    const { app, port } = await geraetVerbinden();
    const adb = new MiniAdb(paar.privateKey, paar.publicKey);
    await adb.verbinden(port);
    await adb.anmelden();
    const anfrage = await app.rahmen.warten((r) => r.typ === Typ.ANFRAGE);
    const a = JSON.parse(new TextDecoder().decode(anfrage.daten)) as Record<string, unknown>;
    expect(a).toMatchObject({ art: "adb", benutzer: null, frist: FRIST });
    expect(a.quelle).toMatch(/^127\.0\.0\.1:\d+$/);
    expect(a.fingerabdruck).toMatch(/^([0-9a-f]{2}:){15}[0-9a-f]{2}$/);
    // adb versucht trotzdem einen Stream: darf nicht beim Gerät ankommen
    adb.senden(Befehl.OPEN, 1, 0, "shell:echo geheim\0");
    await adb.geschlossen;
    expect(app.verlauf.filter((r) => r.typ === Typ.OEFFNEN || r.typ === Typ.DATEN)).toEqual([]);
    expect(adb.pakete.alle().some((p) => p.befehl === Befehl.CNXN)).toBe(false);
    await app.rahmen.warten((r) => r.typ === Typ.SITZUNG_ENDE && r.kanal === anfrage.kanal);
    app.schliessen();
  });

  it("Bremse: nach Ablehnung fragt derselbe Schlüssel nicht mehr; hinterlegter Name steht in der Anfrage", async () => {
    const { app, port } = await geraetVerbinden();
    app.autoAntwort = false;
    const versuch = async () => {
      const adb = new MiniAdb(paar.privateKey, paar.publicKey);
      await adb.verbinden(port);
      await adb.anmelden();
      await adb.geschlossen;
    };
    const anfragen = () => app.verlauf.filter((r) => r.typ === Typ.ANFRAGE).map((r) => JSON.parse(new TextDecoder().decode(r.daten)) as Record<string, unknown>);
    await versuch();
    expect(anfragen()).toHaveLength(1);
    expect(anfragen()[0]).toMatchObject({ schluesselName: null, schluesselKommentar: "test@rosenweg" });
    await versuch();
    await versuch();
    expect(anfragen()).toHaveLength(1);
    const f = anfragen()[0]!.fingerabdruck as string;
    expect(meldungen.filter((m) => m.startsWith("gebremst") && m.includes(f))).toHaveLength(1);
    expect(register.schluesselBenennen(f, "Claude (th1)", "Tina")).toBe(true);
    verwaltung.bremse.aufheben(f);
    app.autoAntwort = true;
    const adb = new MiniAdb(paar.privateKey, paar.publicKey);
    await adb.verbinden(port);
    await adb.anmelden();
    await adb.pakete.warten((p) => p.befehl === Befehl.CNXN);
    expect(anfragen()[1]).toMatchObject({ schluesselName: "Claude (th1)", schluesselKommentar: "test@rosenweg" });
    adb.schliessen();
    register.schluesselBenennen(f, "", "");
    app.schliessen();
  });

  it("schliesst bei Ablehnung", async () => {
    const { app, port } = await geraetVerbinden();
    app.autoAntwort = false;
    const adb = new MiniAdb(paar.privateKey, paar.publicKey);
    await adb.verbinden(port);
    await adb.anmelden();
    await adb.geschlossen;
    expect(app.verlauf.some((r) => r.typ === Typ.OEFFNEN)).toBe(false);
    app.schliessen();
  });

  it("nach Erlauben: CNXN mit Banner, shell-Stream hin und zurück", async () => {
    const { app, port } = await geraetVerbinden();
    app.autoAntwort = true;
    const adb = new MiniAdb(paar.privateKey, paar.publicKey);
    await adb.verbinden(port);
    await adb.anmelden();
    const cnxn = await adb.pakete.warten((p) => p.befehl === Befehl.CNXN);
    expect(new TextDecoder().decode(cnxn.daten)).toBe("device::ro.product.name=schein;ro.product.model=Schein;ro.product.device=schein;features=shell_v2,cmd");
    adb.senden(Befehl.OPEN, 7, 0, "shell:echo hallo welt\0");
    const okay = await adb.pakete.warten((p) => p.befehl === Befehl.OKAY && p.arg1 === 7);
    const wrte = await adb.pakete.warten((p) => p.befehl === Befehl.WRTE && p.arg1 === 7);
    expect(new TextDecoder().decode(wrte.daten)).toBe("hallo welt\n");
    adb.senden(Befehl.OKAY, 7, okay.arg0);
    await adb.pakete.warten((p) => p.befehl === Befehl.CLSE && p.arg1 === 7);
    // Guthaben für die weitergegebenen Bytes geht an die App
    // (die Schein-App schickt kein GUTHABEN-Echo; der Server sendet es)
    adb.schliessen();
    await app.rahmen.warten((r) => r.typ === Typ.SITZUNG_ENDE);
    app.schliessen();
  });

  it("grosse Datenmengen mit Flusssteuerung (cat)", async () => {
    const { app, port } = await geraetVerbinden();
    app.autoAntwort = true;
    const adb = new MiniAdb(paar.privateKey, paar.publicKey);
    await adb.verbinden(port);
    await adb.anmelden();
    await adb.pakete.warten((p) => p.befehl === Befehl.CNXN);
    adb.senden(Befehl.OPEN, 9, 0, "shell:cat\0");
    const okay = await adb.pakete.warten((p) => p.befehl === Befehl.OKAY && p.arg1 === 9);
    const lokal = okay.arg0;
    const daten = randomBytes(3 * 1024 * 1024 + 123);
    const zurueck: Buffer[] = [];
    let erhalten = 0;
    // Echo lesen und jedes WRTE bestätigen
    const lesen = (async () => {
      while (erhalten < daten.length) {
        const w = await adb.pakete.warten((p) => p.befehl === Befehl.WRTE && p.arg1 === 9, 10_000);
        zurueck.push(Buffer.from(w.daten));
        erhalten += w.daten.length;
        adb.senden(Befehl.OKAY, 9, lokal);
      }
    })();
    for (let i = 0; i < daten.length; i += 200 * 1024) {
      adb.senden(Befehl.WRTE, 9, lokal, daten.subarray(i, i + 200 * 1024));
      await adb.pakete.warten((p) => p.befehl === Befehl.OKAY && p.arg1 === 9 && p.arg0 === lokal, 10_000);
    }
    await lesen;
    expect(Buffer.concat(zurueck).equals(daten)).toBe(true);
    adb.schliessen();
    app.schliessen();
  }, 30_000);

  it("Port fest je Gerät, zu ohne Gerät, neuer Tunnel ersetzt alten", async () => {
    const app = new ScheinApp();
    const erst = await geraetVerbinden(app);
    const zweit = new ScheinApp();
    Object.assign(zweit, { privat: app.privat, spki: app.spki });
    const ersatz = await geraetVerbinden(zweit);
    expect(ersatz.port).toBe(erst.port);
    await new Promise((a) => app.ws.once("close", a));
    zweit.schliessen();
    await warten(200);
    await expect(new Promise((auf, ab) => {
      const s = connect({ port: erst.port, host: "127.0.0.1" }, () => auf(s.destroy()));
      s.on("error", ab);
    })).rejects.toThrow(/ECONNREFUSED/);
    const wieder = await geraetVerbinden(Object.assign(new ScheinApp(), { privat: app.privat, spki: app.spki }));
    expect(wieder.port).toBe(erst.port);
    wieder.app.schliessen();
  });

  it("schliesst Technik, deren Signatur nicht zum Schlüssel passt", async () => {
    const { app, port } = await geraetVerbinden();
    const fremd = rsaPaar();
    // signiert mit einem Schlüssel, schickt aber einen anderen
    const adb = new MiniAdb(fremd.privateKey, paar.publicKey);
    await adb.verbinden(port);
    await adb.anmelden();
    await adb.geschlossen;
    expect(app.verlauf.some((r) => r.typ === Typ.ANFRAGE)).toBe(false);
    app.schliessen();
  });

  it("schliesst bei kaputtem Paket", async () => {
    const { app, port } = await geraetVerbinden();
    const s = connect({ port, host: "127.0.0.1" });
    await new Promise((a) => s.once("connect", a));
    const p = kodieren({ befehl: Befehl.CNXN, arg0: 0x01000001, arg1: 4096, daten: new Uint8Array(0) });
    p[20] = 1;
    s.write(p);
    await new Promise((a) => s.once("close", a));
    app.schliessen();
  });
});
