import * as client from "openid-client";
import type { IncomingMessage, ServerResponse } from "node:http";
import { cookieSetzen, cookiesLesen, pruefen, signieren } from "./cookie.js";

/**
 * Web-Anmeldung über authentik (OIDC Code-Flow mit PKCE). Zugelassen nur Mitglieder der Gruppen aus
 * RW_DEBUG_GRUPPEN (Claim `groups`). Die Sitzung liegt als signiertes Cookie beim Browser.
 */

export interface WebPerson {
  name: string;
  email: string;
  gruppen: string[];
  /** Ablauf (ms seit 1970) */
  bis: number;
}

interface Vorgang {
  verifier: string;
  state: string;
  bis: number;
}

export const SITZUNG_COOKIE = "rwdebug_sitzung";
const VORGANG_COOKIE = "rwdebug_anmeldung";
const SITZUNG_MS = 8 * 3600_000;
const VORGANG_MS = 10 * 60_000;

export interface OidcOptionen {
  issuer: string;
  clientId: string;
  clientSecret: string;
  oeffentlicheUrl: string;
  schluessel: string;
  gruppen: string[];
  /** Meldungen ins Journal. */
  protokoll?: (meldung: string) => void;
}

export class WebAnmeldung {
  private konfig: Promise<client.Configuration> | undefined;
  private readonly sicher: boolean;
  private readonly zurueck: string;

  constructor(private readonly o: OidcOptionen) {
    if (o.schluessel.length < 32) throw new Error("RW_DEBUG_SITZUNG_SCHLUESSEL fehlt oder ist kürzer als 32 Zeichen");
    this.sicher = o.oeffentlicheUrl.startsWith("https://");
    this.zurueck = `${o.oeffentlicheUrl}/anmelden/zurueck`;
  }

  private oidc(): Promise<client.Configuration> {
    if (!this.konfig) {
      this.konfig = client.discovery(new URL(this.o.issuer), this.o.clientId, this.o.clientSecret);
      this.konfig.catch(() => (this.konfig = undefined));
    }
    return this.konfig;
  }

  /** Angemeldete, zugelassene Person aus dem Cookie, sonst null. */
  person(req: IncomingMessage): WebPerson | null {
    const p = pruefen<WebPerson>(this.o.schluessel, cookiesLesen(req.headers.cookie).get(SITZUNG_COOKIE));
    if (!p || typeof p.bis !== "number" || p.bis < Date.now()) return null;
    if (!Array.isArray(p.gruppen) || !p.gruppen.some((g) => this.o.gruppen.includes(g.toLowerCase()))) return null;
    return p;
  }

  async anmelden(res: ServerResponse): Promise<void> {
    const konfig = await this.oidc();
    const verifier = client.randomPKCECodeVerifier();
    const state = client.randomState();
    const url = client.buildAuthorizationUrl(konfig, {
      redirect_uri: this.zurueck,
      scope: "openid profile email",
      code_challenge: await client.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
      state,
    });
    const vorgang: Vorgang = { verifier, state, bis: Date.now() + VORGANG_MS };
    res.writeHead(302, {
      location: url.href,
      "set-cookie": cookieSetzen(VORGANG_COOKIE, signieren(this.o.schluessel, vorgang), { sicher: this.sicher, maxAlter: VORGANG_MS / 1000, pfad: "/anmelden" }),
    });
    res.end();
  }

  /** Rückkehr von authentik. Liefert die Person oder einen Fehlertext. */
  async zurueckKommen(req: IncomingMessage, res: ServerResponse): Promise<WebPerson | string> {
    const vorgang = pruefen<Vorgang>(this.o.schluessel, cookiesLesen(req.headers.cookie).get(VORGANG_COOKIE));
    if (!vorgang || vorgang.bis < Date.now()) return "Anmeldung abgelaufen – bitte neu beginnen.";
    const aktuell = new URL(req.url ?? "/", this.o.oeffentlicheUrl);
    const fehler = aktuell.searchParams.get("error");
    if (fehler) {
      // authentik lehnt ab (z. B. falsch eingerichteter Provider): klar sagen statt «Serverfehler».
      this.o.protokoll?.(`Anmeldung von authentik abgelehnt: ${fehler} ${aktuell.searchParams.get("error_description") ?? ""}`);
      return `authentik hat die Anmeldung abgelehnt (${fehler}). Bitte Technik melden.`;
    }
    const konfig = await this.oidc();
    let tokens: Awaited<ReturnType<typeof client.authorizationCodeGrant>>;
    try {
      tokens = await client.authorizationCodeGrant(konfig, aktuell, { pkceCodeVerifier: vorgang.verifier, expectedState: vorgang.state });
    } catch (f) {
      this.o.protokoll?.(`Token-Tausch fehlgeschlagen: ${(f as Error).message}`);
      return "Die Anmeldung bei authentik ist fehlgeschlagen – bitte neu beginnen.";
    }
    const claims = tokens.claims();
    if (!claims) return "authentik hat kein ID-Token geschickt.";
    const gruppen = Array.isArray(claims.groups) ? claims.groups.filter((g): g is string => typeof g === "string") : [];
    if (!gruppen.some((g) => this.o.gruppen.includes(g.toLowerCase()))) {
      return "Kein Zugang: Rosenweg Debug ist nur für die Gruppe Technik.";
    }
    const person: WebPerson = {
      name: typeof claims.name === "string" ? claims.name : typeof claims.preferred_username === "string" ? claims.preferred_username : "",
      email: typeof claims.email === "string" ? claims.email : "",
      gruppen,
      bis: Date.now() + SITZUNG_MS,
    };
    res.setHeader("set-cookie", [
      cookieSetzen(SITZUNG_COOKIE, signieren(this.o.schluessel, person), { sicher: this.sicher, maxAlter: SITZUNG_MS / 1000 }),
      cookieSetzen(VORGANG_COOKIE, "", { sicher: this.sicher, maxAlter: 0, pfad: "/anmelden" }),
    ]);
    return person;
  }

  abmelden(res: ServerResponse): void {
    res.setHeader("set-cookie", cookieSetzen(SITZUNG_COOKIE, "", { sicher: this.sicher, maxAlter: 0 }));
  }

  /** Gruppe für die Anzeige am Gerät: die erste zugelassene. */
  gruppeVon(p: WebPerson): string {
    return p.gruppen.find((g) => this.o.gruppen.includes(g.toLowerCase())) ?? "";
  }
}
