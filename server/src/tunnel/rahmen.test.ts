import { describe, expect, it } from "vitest";
import { dekodieren, guthaben, guthabenLesen, kodieren, MAX_DATEN, RahmenFehler, START_GUTHABEN, text, Typ } from "./rahmen.js";

/** Gemeinsame Testvektoren mit android/…/tunnel/RahmenTest.kt – beide müssen gleich bleiben. */
const hex = (s: string) => Uint8Array.from(Buffer.from(s, "hex"));

describe("Rahmen", () => {
  it("OEFFNEN wie in der App", () => {
    expect(kodieren(text(Typ.OEFFNEN, 7, "shell:id"))).toEqual(hex("0100000007" + "7368656c6c3a6964"));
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
