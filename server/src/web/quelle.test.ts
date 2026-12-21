import type { IncomingMessage } from "node:http";
import { describe, expect, it } from "vitest";
import { httpQuelle } from "./app.js";

const anfrage = (von: string, port: number, kopf: Record<string, string>) =>
  ({ socket: { remoteAddress: von, remotePort: port }, headers: kopf }) as unknown as IncomingMessage;

describe("httpQuelle", () => {
  it("glaubt X-Real-Ip nur der Edge", () => {
    const k = { "x-real-ip": "100.64.5.7", "x-forwarded-for": "1.2.3.4" };
    expect(httpQuelle(anfrage("::ffff:100.64.2.40", 5000, k), ["100.64.2.40"])).toBe("100.64.5.7");
    expect(httpQuelle(anfrage("::ffff:100.64.9.9", 5000, k), ["100.64.2.40"])).not.toContain("100.64.5.7");
    expect(httpQuelle(anfrage("::ffff:100.64.9.9", 5000, k))).toContain("100.64.9.9");
  });
  it("nimmt sonst den ersten X-Forwarded-For-Eintrag der Edge", () => {
    const k = { "x-forwarded-for": "2a02:16a:1400:5::9, 100.64.2.40" };
    expect(httpQuelle(anfrage("100.64.2.40", 1, k), ["100.64.2.40"])).toContain("2a02:16a:1400:5::9");
  });
});
