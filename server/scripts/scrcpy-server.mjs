// Lädt scrcpy-server (offizielles Release) für die Bildschirm-Ansicht und prüft die SHA-256.
// Ersetzt @yume-chan/fetch-scrcpy-server (dessen Entpack-Abhängigkeiten haben kritische npm-audit-Befunde).
// Version und Hash müssen zu AdbScrcpyOptionsLatest aus @yume-chan/adb-scrcpy passen.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

export const VERSION = "3.3.3";
const SHA256 = "7e70323ba7f259649dd4acce97ac4fefbae8102b2c6d91e2e7be613fd5354be0";
const ziel = new URL("../web/scrcpy/server.bin", import.meta.url);

const passt = (d) => createHash("sha256").update(d).digest("hex") === SHA256;

if (existsSync(ziel) && passt(readFileSync(ziel))) process.exit(0);
const url = `https://github.com/Genymobile/scrcpy/releases/download/v${VERSION}/scrcpy-server-v${VERSION}`;
const antwort = await fetch(url);
if (!antwort.ok) throw new Error(`scrcpy-server: HTTP ${antwort.status}`);
const daten = Buffer.from(await antwort.arrayBuffer());
if (!passt(daten)) throw new Error("scrcpy-server: SHA-256 stimmt nicht");
mkdirSync(new URL(".", ziel), { recursive: true });
writeFileSync(ziel, daten);
console.log(`scrcpy-server ${VERSION} geladen`);
