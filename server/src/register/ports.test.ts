import { describe, expect, it } from "vitest";
import { BereichVoll, portFuer, SpeicherImRam } from "./ports.js";

describe("feste Ports", () => {
  const bereich = { von: 41000, bis: 41002 };

  it("vergibt den kleinsten freien Port und behält ihn", () => {
    const s = new SpeicherImRam();
    expect(portFuer(s, "A", bereich)).toBe(41000);
    expect(portFuer(s, "B", bereich)).toBe(41001);
    expect(portFuer(s, "A", bereich)).toBe(41000);
  });

  it("gibt einen Port erst nach «vergessen» wieder her", () => {
    const s = new SpeicherImRam();
    portFuer(s, "A", bereich);
    portFuer(s, "B", bereich);
    s.vergessen("A");
    expect(portFuer(s, "C", bereich)).toBe(41000);
    expect(portFuer(s, "B", bereich)).toBe(41001);
  });

  it("meldet einen vollen Bereich", () => {
    const s = new SpeicherImRam();
    for (const g of ["A", "B", "C"]) portFuer(s, g, bereich);
    expect(() => portFuer(s, "D", bereich)).toThrow(BereichVoll);
  });
});
