import { createServer } from "node:http";
import { konfigLesen } from "./konfig.js";

/**
 * Rosenweg Debug Server – Gerüst (Etappe 1): liest die Einstellungen und beantwortet /gesund.
 * Tunnel, ADB-Ports und Web-Übersicht folgen in Etappe 3 (docs/architektur.md).
 */
const konfig = konfigLesen();

const server = createServer((req, res) => {
  if (req.url === "/gesund") {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end("ok\n");
    return;
  }
  res.writeHead(404).end();
});

server.listen(konfig.httpPort, konfig.httpAdresse, () => {
  console.log(`rosenweg-debug lauscht auf [${konfig.httpAdresse}]:${konfig.httpPort}, ADB-Ports ${konfig.portVon}–${konfig.portBis}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
