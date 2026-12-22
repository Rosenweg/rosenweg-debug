/** Geräteliste der Web-Übersicht. */

interface Geraet {
  geraeteId: string;
  port: number;
  hersteller: string;
  modell: string;
  android: string;
  person: string;
  personEmail: string;
  zuletzt: number;
  adbConnect: string;
  verbunden: boolean;
  adb?: string;
}

const ADB_TEXT: Record<string, string> = {
  tls: "bereit (Drahtlos-Debugging)",
  "5555": "bereit (Port 5555)",
  keiner: "nicht bereit",
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, klasse?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (klasse) e.className = klasse;
  return e;
}

function zeit(ms: number): string {
  return new Date(ms).toLocaleString("de-CH", { dateStyle: "short", timeStyle: "short" });
}

async function laden(): Promise<void> {
  const r = await fetch("/web/api/geraete", { cache: "no-store" });
  if (r.status === 401) {
    location.href = "/anmelden";
    return;
  }
  const { geraete } = (await r.json()) as { geraete: Geraet[] };
  const liste = document.getElementById("geraete")!;
  liste.replaceChildren();
  document.getElementById("leer")!.hidden = geraete.length > 0;
  for (const g of geraete) {
    const karte = el("section", undefined, "karte geraet");
    const kopf = el("div");
    kopf.append(
      el("h2", `${g.hersteller} ${g.modell}`.trim() || g.geraeteId),
      el("div", `Android ${g.android} · ${g.geraeteId}`, "klein"),
    );
    const stand = el("span", g.verbunden ? "verbunden" : "nicht verbunden", g.verbunden ? "pille" : "pille aus");
    const angaben = el("div", undefined, "angaben");
    const angabe = (titel: string, wert: string) => {
      const d = el("div");
      d.append(el("div", titel, "titel"), el("div", wert, "wert"));
      return d;
    };
    angaben.append(
      angabe("ADB", g.verbunden ? (ADB_TEXT[g.adb ?? "keiner"] ?? g.adb ?? "") : "Port zu"),
      angabe("Freigegeben von", g.person || g.personEmail),
      angabe("Zuletzt", zeit(g.zuletzt)),
    );
    const verbindung = el("div", undefined, "verbindung");
    verbindung.append(el("code", g.adbConnect));
    const aktionen = el("div");
    if (g.verbunden) {
      const a = el("a", "Bildschirm", "knopf");
      a.href = `/bildschirm.html?geraet=${encodeURIComponent(g.geraeteId)}`;
      aktionen.append(a);
    } else {
      const b = el("button", "Vergessen", "leise");
      b.type = "button";
      b.title = "Eintrag und Port freigeben (das Gerät bekommt beim nächsten Mal einen neuen Port)";
      b.onclick = async () => {
        if (!confirm(`${g.modell || g.geraeteId} vergessen? Port ${g.port} wird frei.`)) return;
        await fetch(`/web/api/geraete/${g.geraeteId}/vergessen`, { method: "POST", headers: { "x-rosenweg-debug": "1" } });
        await laden();
      };
      aktionen.append(b);
    }
    const rechts = el("div");
    rechts.style.textAlign = "right";
    rechts.append(stand);
    karte.append(kopf, rechts, verbindung, angaben, aktionen);
    liste.append(karte);
  }
}

interface Schluessel {
  fingerabdruck: string;
  kommentar: string;
  name: string;
  benanntVon: string;
  zuletzt: number;
  pauseBis: number | null;
}

async function schluesselSenden(f: string, was: string, daten: object = {}): Promise<void> {
  const r = await fetch(`/web/api/schluessel/${f}/${was}`, {
    method: "POST",
    headers: { "x-rosenweg-debug": "1", "content-type": "application/json" },
    body: JSON.stringify(daten),
  });
  if (!r.ok) alert("Das hat nicht geklappt. Bitte neu laden und nochmals versuchen.");
  await schluesselLaden();
}

async function schluesselLaden(): Promise<void> {
  const r = await fetch("/web/api/schluessel", { cache: "no-store" });
  if (!r.ok) return;
  const { schluessel } = (await r.json()) as { schluessel: Schluessel[] };
  document.getElementById("schluessel-karte")!.hidden = schluessel.length === 0;
  document.getElementById("schluessel")!.replaceChildren(
    ...schluessel.map((s) => {
      const zeile = el("div", undefined, "schluessel");
      const text = el("div");
      const laut = s.kommentar ? `laut Schlüssel: ${s.kommentar} · ` : "";
      text.append(
        el("div", s.name || "Ohne Namen", "wert"),
        el("div", `${laut}zuletzt ${zeit(s.zuletzt)}${s.benanntVon ? ` · benannt von ${s.benanntVon}` : ""}`, "klein"),
        el("div", s.fingerabdruck, "klein"),
      );
      const aktionen = el("div");
      if (s.pauseBis) {
        const p = el("button", "Pause aufheben", "leise");
        p.type = "button";
        p.title = `Fragt bis ${zeit(s.pauseBis)} nicht mehr am Handy an`;
        p.onclick = () => void schluesselSenden(s.fingerabdruck, "pause-aufheben");
        aktionen.append(p);
      }
      const b = el("button", s.name ? "Umbenennen" : "Benennen", "leise");
      b.type = "button";
      b.onclick = () => {
        const name = prompt(`Name für den Schlüssel ${s.fingerabdruck} (leer = entfernen)`, s.name || s.kommentar);
        if (name !== null) void schluesselSenden(s.fingerabdruck, "name", { name });
      };
      aktionen.append(b);
      zeile.append(text, aktionen);
      return zeile;
    }),
  );
}

async function ich(): Promise<void> {
  const r = await fetch("/web/api/ich");
  if (r.ok) document.getElementById("ich")!.textContent = ((await r.json()) as { name: string }).name;
}

void ich();
void laden();
void schluesselLaden();
setInterval(() => {
  void laden();
  void schluesselLaden();
}, 10_000);
