import { execFile } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Register } from "./register/register.js";
import { Verwaltung } from "./verwaltung.js";
import { appErstellen } from "./web/app.js";
import { ScheinApp } from "./test/hilfe.js";
import { Typ } from "./tunnel/rahmen.js";

/**
 * Probelauf mit dem echten adb (platform-tools), falls vorhanden: eigener adb-Server auf einem
 * eigenen Port, damit kein anderer adb-Server gestört wird.
 */
const ADB = process.env.ADB ?? join(homedir(), "sdk/android/platform-tools/adb");
const mitAdb = existsSync(ADB);
const lauf = promisify(execFile);
mkdirSync(join(homedir(), ".cache/rosenweg-debug-adbtest"), { recursive: true });
const env = { ...process.env, ANDROID_ADB_SERVER_PORT: "5199", HOME: join(homedir(), ".cache/rosenweg-debug-adbtest") };

async function adb(...args: string[]): Promise<string> {
  const { stdout } = await lauf(ADB, args, { env, timeout: 20_000 });
  return stdout;
}

describe.skipIf(!mitAdb)("echtes adb", () => {
  let server: Server;
  let register: Register;
  let verwaltung: Verwaltung;
  let url: string;

  beforeAll(async () => {
    register = new Register(":memory:");
    verwaltung = new Verwaltung({ register, bereich: { von: 42200, bis: 42210 }, adbAdresse: "::", frist: 10, protokoll: () => {} });
    server = appErstellen({
      verwaltung, register, tokenPruefen: async () => ({ name: "T", email: "", gruppen: [] }), anmeldung: null,
      oeffentlicheUrl: "https://x", adbName: "x", webVerzeichnis: "/nirgends", protokoll: () => {},
    });
    await new Promise<void>((a) => server.listen({ port: 0, host: "127.0.0.1" }, a));
    url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/geraet/tunnel`;
  });

  afterAll(async () => {
    await adb("kill-server").catch(() => "");
    verwaltung.alleSchliessen();
    await new Promise((a) => server.close(a));
  });

  it("adb connect, Bewilligung, adb shell echo", async () => {
    // ohne shell_v2: adb nutzt dann das einfache shell:-Protokoll der Schein-App
    const app = new ScheinApp([]);
    await app.verbinden(url);
    const w = await app.rahmen.warten((r) => r.typ === Typ.WILLKOMMEN);
    const { port } = JSON.parse(new TextDecoder().decode(w.daten)) as { port: number };
    app.autoAntwort = true;
    const verbunden = await adb("connect", `127.0.0.1:${port}`);
    // wie bei einem echten Gerät: bis zur Bewilligung meldet adb «failed to authenticate» (unauthorized)
    expect(verbunden).toMatch(/connected to|failed to authenticate/);
    const anfrage = await app.rahmen.warten((r) => r.typ === Typ.ANFRAGE, 10_000);
    expect(JSON.parse(new TextDecoder().decode(anfrage.daten))).toMatchObject({ art: "adb" });
    // adb braucht einen Moment, bis das Gerät «device» ist
    await adb("-s", `127.0.0.1:${port}`, "wait-for-device");
    const aus = await adb("-s", `127.0.0.1:${port}`, "shell", "echo", "hallo");
    expect(aus.trim()).toBe("hallo");
    await adb("disconnect", `127.0.0.1:${port}`);
    app.schliessen();
  }, 60_000);
});
