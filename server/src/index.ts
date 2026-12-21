import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { tokenPruefer } from "./anmeldung/geraeteToken.js";
import { WebAnmeldung } from "./anmeldung/oidc.js";
import { konfigLesen } from "./konfig.js";
import { Register } from "./register/register.js";
import { Verwaltung } from "./verwaltung.js";
import { appErstellen } from "./web/app.js";

/** Rosenweg Debug Server: Tunnel der Geräte, feste ADB-Ports, Web-Übersicht (docs/architektur.md). */
const konfig = konfigLesen();
const protokoll = (m: string) => console.log(m);

mkdirSync(konfig.datenVerzeichnis, { recursive: true, mode: 0o700 });
const register = new Register(join(konfig.datenVerzeichnis, "register.db"));
const verwaltung = new Verwaltung({
  register,
  bereich: { von: konfig.portVon, bis: konfig.portBis },
  adbAdresse: konfig.adbAdresse,
  frist: konfig.bewilligungFrist,
  protokoll,
});

let anmeldung: WebAnmeldung | null = null;
if (konfig.oidcClientId && konfig.oidcClientSecret && konfig.sitzungSchluessel) {
  anmeldung = new WebAnmeldung({
    issuer: konfig.authentikIssuer,
    clientId: konfig.oidcClientId,
    clientSecret: konfig.oidcClientSecret,
    oeffentlicheUrl: konfig.oeffentlicheUrl,
    schluessel: konfig.sitzungSchluessel,
    gruppen: konfig.gruppen,
    protokoll,
  });
} else {
  protokoll("Web-Übersicht aus: RW_DEBUG_OIDC_CLIENT_ID/_SECRET oder RW_DEBUG_SITZUNG_SCHLUESSEL fehlen");
}

const server = appErstellen({
  verwaltung,
  register,
  tokenPruefen: tokenPruefer(konfig.anmeldungUrl),
  anmeldung,
  oeffentlicheUrl: konfig.oeffentlicheUrl,
  adbName: konfig.adbName,
  webVerzeichnis: konfig.webVerzeichnis,
  protokoll,
  vertrauteProxys: konfig.vertrauteProxys,
});

server.listen({ port: konfig.httpPort, host: konfig.httpAdresse, ipv6Only: false }, () => {
  protokoll(`rosenweg-debug lauscht auf [${konfig.httpAdresse}]:${konfig.httpPort}, ADB-Ports ${konfig.portVon}–${konfig.portBis}, Gruppen ${konfig.gruppen.join(",")}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    verwaltung.alleSchliessen();
    server.close(() => {
      register.schliessen();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
