import { describe, expect, it } from "vitest";
import { dekodieren, guthaben, guthabenLesen, kodieren, MAX_DATEN, oeffnen, oeffnenLesen, RahmenFehler, START_GUTHABEN, Typ } from "./rahmen.js";

/** Gemeinsame Testvektoren mit android/…/tunnel/RahmenTest.kt – beide müssen gleich bleiben. */
const hex = (s: string) => Uint8Array.from(Buffer.from(s, "hex"));

describe("Rahmen", () => {
  it("OEFFNEN wie in der App", () => {
    const b = kodieren(oeffnen(7, 2, "shell:id"));
    expect(b).toEqual(hex("0100000007" + "00000002" + "7368656c6c3a6964"));
    expect(oeffnenLesen(dekodieren(b))).toEqual({ sitzung: 2, dienst: "shell:id" });
  });

  it("neue Typen", () => {
    expect(dekodieren(hex("1200000004")).typ).toBe(Typ.SITZUNG_ENDE);
    expect(dekodieren(hex("2300000000")).typ).toBe(Typ.HERAUSFORDERUNG);
  });

  it("GUTHABEN wie in der App", () => {
    const b = kodieren(guthaben(0xffff_fffe, START_GUTHABEN));
    expect(b).toEqual(hex("04fffffffe00100000"));
    expect(guthabenLesen(dekodieren(b))).toBe(START_GUTHABEN);
  });

  it("hin und zurück", () => {
    const daten = Uint8Array.from({ length: 1000 }, (_, i) => i & 0xff);
    const r = dekodieren(kodieren({ typ: Typ.DATEN, kanal: 0x8000_0001, daten }));
    expect(r.typ).toBe(Typ.DATEN);
    expect(r.kanal).toBe(0x8000_0001);
    expect(r.daten).toEqual(daten);
  });

  it("leerer ZU-Rahmen", () => {
    const r = dekodieren(hex("0500000003"));
    expect(r).toEqual({ typ: Typ.ZU, kanal: 3, daten: new Uint8Array(0) });
  });

  it("Fehler", () => {
    expect(() => dekodieren(hex("01000000"))).toThrow(RahmenFehler);
    expect(() => dekodieren(hex("7f00000001"))).toThrow(RahmenFehler);
    expect(() => kodieren({ typ: Typ.DATEN, kanal: 1, daten: new Uint8Array(MAX_DATEN + 1) })).toThrow(RahmenFehler);
  });
});
