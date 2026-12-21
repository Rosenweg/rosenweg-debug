import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AuthArt, Befehl, kodieren, PaketFehler, PaketLeser, pruefsumme } from "./paket.js";
import { schluesselLesen, SchluesselFehler, signaturPasst } from "./schluessel.js";
import { adbSignieren, androidSchluessel, rsaPaar } from "../test/hilfe.js";

describe("ADB-Pakete", () => {
  it("hin und zurück, auch zerstückelt", () => {
    const a = kodieren({ befehl: Befehl.OPEN, arg0: 5, arg1: 0, daten: new TextEncoder().encode("shell:id\0") });
    const b = kodieren({ befehl: Befehl.OKAY, arg0: 1, arg1: 5, daten: new Uint8Array(0) });
    const alles = new Uint8Array([...a, ...b]);
    const leser = new PaketLeser();
    const pakete = [];
    for (let i = 0; i < alles.length; i += 7) pakete.push(...leser.lesen(alles.subarray(i, i + 7)));
    expect(pakete.map((p) => p.befehl)).toEqual([Befehl.OPEN, Befehl.OKAY]);
    expect(new TextDecoder().decode(pakete[0]!.daten)).toBe("shell:id\0");
    expect(pakete[1]).toMatchObject({ arg0: 1, arg1: 5 });
  });

  it("Kopf wie adbd (CNXN)", () => {
    const b = kodieren({ befehl: Befehl.CNXN, arg0: 0x01000001, arg1: 4096, daten: new TextEncoder().encode("ab") });
    expect(Buffer.from(b.subarray(0, 24)).toString("hex")).toBe(
      "434e584e" + "01000001" + "00100000" + "02000000" + "c3000000" + "bcb1a7b1",
    );
    expect(pruefsumme(new TextEncoder().encode("ab"))).toBe(0xc3);
  });

  it("lehnt kaputte Pakete ab", () => {
    const gut = kodieren({ befehl: Befehl.WRTE, arg0: 1, arg1: 2, daten: new Uint8Array([1, 2, 3]) });
    const magic = gut.slice();
    magic[20] = 0;
    expect(() => new PaketLeser().lesen(magic)).toThrow(PaketFehler);
    const summe = gut.slice();
    summe[16] = 99;
    expect(() => new PaketLeser().lesen(summe)).toThrow(PaketFehler);
    const ohne = gut.slice();
    ohne.fill(0, 16, 20);
    const pflicht = new PaketLeser();
    expect(new PaketLeser().lesen(ohne)).toHaveLength(1);
    pflicht.pruefsummePflicht = true;
    expect(() => pflicht.lesen(ohne)).toThrow(PaketFehler);
    const gross = gut.slice();
    new DataView(gross.buffer).setUint32(12, 300 * 1024, true);
    expect(() => new PaketLeser().lesen(gross)).toThrow(PaketFehler);
  });
});

describe("ADB-Schlüssel", () => {
  const paar = rsaPaar();
  const text = `${androidSchluessel(paar.publicKey)} technik@pc\0`;

  it("liest den Android-Schlüssel und prüft Signaturen", () => {
    const s = schluesselLesen(new TextEncoder().encode(text));
    expect(s.kommentar).toBe("technik@pc");
    expect(s.fingerabdruck).toMatch(/^([0-9a-f]{2}:){15}[0-9a-f]{2}$/);
    expect(s.schluessel.export({ format: "jwk" }).n).toBe(paar.publicKey.export({ format: "jwk" }).n);
    const token = randomBytes(20);
    expect(signaturPasst(s.schluessel, token, adbSignieren(paar.privateKey, token))).toBe(true);
    expect(signaturPasst(s.schluessel, randomBytes(20), adbSignieren(paar.privateKey, token))).toBe(false);
    const fremd = rsaPaar();
    expect(signaturPasst(s.schluessel, token, adbSignieren(fremd.privateKey, token))).toBe(false);
    expect(signaturPasst(s.schluessel, token, new Uint8Array(256))).toBe(false);
  });

  it("lehnt Unsinn ab", () => {
    expect(() => schluesselLesen(new TextEncoder().encode("kein base64!"))).toThrow(SchluesselFehler);
    expect(() => schluesselLesen(new TextEncoder().encode("QUFBQQ== x"))).toThrow(SchluesselFehler);
    expect(AuthArt.RSAPUBLICKEY).toBe(3);
  });
});
