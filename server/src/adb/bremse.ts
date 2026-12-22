/**
 * Bremse gegen Dauer-Anfragen (Stefan 21.12.2026): adb verbindet sich nach einer Ablehnung von selbst
 * immer wieder neu, und jeder Versuch fragte am Gerät. Endet eine Anfrage ohne Erlaubnis (abgelehnt,
 * Frist abgelaufen, Technik weg), ruhen Anfragen desselben Schlüssels an dasselbe Gerät; ebenso,
 * solange schon eine offen ist. Gilt je Gerät und nur für den ADB-Port, nicht für den Browser.
 */
export const PAUSE_MS = 5 * 60_000;

export class Bremse {
  private readonly pausen = new Map<string, { bis: number; gemeldet: boolean }>();
  private readonly offen = new Set<string>();

  constructor(private readonly pauseMs = PAUSE_MS, private readonly uhr: () => number = Date.now) {}

  /** Darf jetzt gefragt werden? Dann gilt die Anfrage als offen, bis [ende]. */
  beginnen(geraet: string, fingerabdruck: string): { ok: true } | { ok: false; grund: string; melden: boolean } {
    const k = `${geraet}|${fingerabdruck}`;
    if (this.offen.has(k)) return { ok: false, grund: "Anfrage dieses Schlüssels läuft schon", melden: false };
    const p = this.pausen.get(k);
    if (p && p.bis > this.uhr()) {
      // adb versucht es im Sekundentakt: nur einmal je Pause ins Protokoll
      const melden = !p.gemeldet;
      p.gemeldet = true;
      return { ok: false, grund: `Pause bis ${new Date(p.bis).toISOString()} (vorher nicht erlaubt)`, melden };
    }
    this.pausen.delete(k);
    this.offen.add(k);
    return { ok: true };
  }

  /** Anfrage entschieden. [pause]: nicht erlaubt, Schlüssel ruht. */
  ende(geraet: string, fingerabdruck: string, pause: boolean): void {
    const k = `${geraet}|${fingerabdruck}`;
    this.offen.delete(k);
    if (!pause) return;
    const jetzt = this.uhr();
    for (const [a, p] of this.pausen) if (p.bis <= jetzt) this.pausen.delete(a);
    this.pausen.set(k, { bis: jetzt + this.pauseMs, gemeldet: false });
  }

  /** Ende der längsten laufenden Pause dieses Schlüssels (irgendein Gerät), sonst null. */
  pauseBis(fingerabdruck: string): number | null {
    let bis = 0;
    for (const [k, p] of this.pausen) if (k.endsWith(`|${fingerabdruck}`) && p.bis > this.uhr()) bis = Math.max(bis, p.bis);
    return bis || null;
  }

  /** Pausen dieses Schlüssels aufheben (Web-Übersicht). */
  aufheben(fingerabdruck: string): void {
    for (const k of [...this.pausen.keys()]) if (k.endsWith(`|${fingerabdruck}`)) this.pausen.delete(k);
  }
}
