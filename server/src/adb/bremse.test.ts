import { describe, expect, it } from "vitest";
import { Bremse } from "./bremse.js";

describe("Bremse", () => {
  it("ruht nach einer nicht erlaubten Anfrage, je Gerät, und meldet einmal", () => {
    let jetzt = 1000;
    const b = new Bremse(500, () => jetzt);
    expect(b.beginnen("g1", "k")).toEqual({ ok: true });
    expect(b.beginnen("g1", "k")).toMatchObject({ ok: false, melden: false }); // schon offen
    b.ende("g1", "k", true);
    expect(b.pauseBis("k")).toBe(1500);
    expect(b.beginnen("g1", "k")).toMatchObject({ ok: false, melden: true });
    expect(b.beginnen("g1", "k")).toMatchObject({ ok: false, melden: false });
    expect(b.beginnen("g2", "k")).toEqual({ ok: true });
    expect(b.beginnen("g1", "anderer")).toEqual({ ok: true });
    jetzt = 1500;
    expect(b.pauseBis("k")).toBeNull();
    expect(b.beginnen("g1", "k")).toEqual({ ok: true });
  });

  it("keine Pause nach Erlauben; aufheben beendet sie", () => {
    const b = new Bremse(500, () => 0);
    b.beginnen("g", "k");
    b.ende("g", "k", false);
    expect(b.beginnen("g", "k")).toEqual({ ok: true });
    b.ende("g", "k", true);
    b.aufheben("k");
    expect(b.beginnen("g", "k")).toEqual({ ok: true });
  });
});
