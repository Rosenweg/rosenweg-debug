/**
 * Feste Ports je Gerät (docs/architektur.md, «Server»): Ein Gerät bekommt beim ersten HALLO den
 * kleinsten freien Port im Bereich und behält ihn für immer; frei wird er nur durch «Gerät vergessen».
 * Speicher ist austauschbar (SQLite im Betrieb, Map in Tests).
 */

export interface PortSpeicher {
  portVon(geraet: string): number | undefined;
  belegte(): Iterable<number>;
  setzen(geraet: string, port: number): void;
  vergessen(geraet: string): void;
}

export interface Bereich {
  von: number;
  bis: number;
}

export class BereichVoll extends Error {}

export function portFuer(speicher: PortSpeicher, geraet: string, bereich: Bereich): number {
  const bekannt = speicher.portVon(geraet);
  if (bekannt !== undefined) return bekannt;
  const belegt = new Set(speicher.belegte());
  for (let p = bereich.von; p <= bereich.bis; p++) {
    if (!belegt.has(p)) {
      speicher.setzen(geraet, p);
      return p;
    }
  }
  throw new BereichVoll(`kein freier Port in ${bereich.von}–${bereich.bis}`);
}

export class SpeicherImRam implements PortSpeicher {
  private readonly ports = new Map<string, number>();
  portVon(geraet: string) {
    return this.ports.get(geraet);
  }
  belegte() {
    return this.ports.values();
  }
  setzen(geraet: string, port: number) {
    this.ports.set(geraet, port);
  }
  vergessen(geraet: string) {
    this.ports.delete(geraet);
  }
}
