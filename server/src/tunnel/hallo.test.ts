import { randomBytes, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { banner, base32, geraeteId, HALLO_ZUSATZ, HalloFehler, halloPruefen } from "./hallo.js";
import { ScheinApp } from "../test/hilfe.js";

const enc = (s: string) => new TextEncoder().encode(s);

describe("Geräte-ID", () => {
  it("Base32 nach RFC 4648 (klein, ohne =)", () => {
    expect(base32(enc(""))).toBe("");
    expect(base32(enc("f"))).toBe("my");
    expect(base32(enc("foobar"))).toBe("mzxw6ytboi");
  });

  it("gleich wie in der App", () => {
    expect(geraeteId(enc("rosenweg"))).toBe("vae657ehk7bujxwo");
  });
});

describe("HALLO", () => {
  const app = new ScheinApp();
  const herausforderung = randomBytes(32);
  const hallo = (aenderung: Record<string, unknown> = {}, h = herausforderung) => {
    const signatur = sign("sha256", Buffer.concat([h, HALLO_ZUSATZ]), { key: app.privat, dsaEncoding: "der" });
    return enc(JSON.stringify({
      version: 1, schluessel: app.spki.toString("base64"), signatur: signatur.toString("base64"),
      app: "0.2.0", android: "14", sdk: 34, hersteller: "Google", modell: "Pixel 7", produkt: "panther", geraet: "panther",
      adb: "tls", merkmale: ["shell_v2", "cmd", "delayed_ack", "Böse;"], ...aenderung,
    }));
  };

  it("prüft Signatur und bildet die Geräte-ID", () => {
    const h = halloPruefen(herausforderung, hallo());
    expect(h.geraeteId).toBe(geraeteId(app.spki));
    expect(h.geraeteId).toMatch(/^[a-z2-7]{16}$/);
    expect(h.merkmale).toEqual(["shell_v2", "cmd", "delayed_ack"]);
    expect(banner(h)).toBe("device::ro.product.name=panther;ro.product.model=Pixel 7;ro.product.device=panther;features=shell_v2,cmd");
  });

  it("lehnt falsche Signatur, fremde Herausforderung und Unsinn ab", () => {
    expect(() => halloPruefen(herausforderung, hallo({}, randomBytes(32)))).toThrow(HalloFehler);
    expect(() => halloPruefen(herausforderung, hallo({ version: 2 }))).toThrow(HalloFehler);
    expect(() => halloPruefen(herausforderung, hallo({ adb: "usb" }))).toThrow(HalloFehler);
    expect(() => halloPruefen(herausforderung, enc("{"))).toThrow(HalloFehler);
    expect(() => halloPruefen(herausforderung, hallo({ schluessel: Buffer.from("x").toString("base64") }))).toThrow(HalloFehler);
  });
});
