/**
 * Bildschirm eines Geräts im Browser (docs/architektur.md, «Bildschirm im Browser»): Tango spricht ADB
 * über einen WebSocket zum Server, der es wie den ADB-Port weiterreicht (Bewilligung am Gerät).
 * scrcpy-server wird hochgeladen und gestartet; das Bild dekodiert WebCodecs.
 */
import { Adb, AdbDaemonTransport, AdbPacket, AdbPacketSerializeStream, type AdbPacketData, type AdbPacketInit } from "@yume-chan/adb";
import AdbWebCredentialStore from "@yume-chan/adb-credential-web";
import { AdbScrcpyClient, AdbScrcpyOptionsLatest } from "@yume-chan/adb-scrcpy";
// Geladen von scripts/scrcpy-server.mjs (Version und Hash dort).
import BIN from "../scrcpy/server.bin?url";
import { type AndroidKeyCode, AndroidKeyEventAction, AndroidMotionEventAction, DefaultServerPath, ScrcpyPointerId } from "@yume-chan/scrcpy";
import { WebCodecsVideoDecoder, WebGLVideoFrameRenderer, BitmapVideoFrameRenderer } from "@yume-chan/scrcpy-decoder-webcodecs";
import { Consumable, ReadableStream, StructDeserializeStream, WritableStream } from "@yume-chan/stream-extra";

const VERSION = "3.3.3";
const stand = document.getElementById("stand")!;
const bild = document.getElementById("bild")!;
const knoepfe = document.getElementById("knoepfe")!;
const geraet = new URLSearchParams(location.search).get("geraet") ?? "";

function zeigen(text: string): void {
  stand.textContent = text;
}

/** ADB-Pakete über einen WebSocket (der Server prüft Cookie und Herkunft). */
function verbindungOeffnen(): Promise<{ readable: ReadableStream<AdbPacketData>; writable: WritableStream<Consumable<AdbPacketInit>>; ws: WebSocket }> {
  return new Promise((auf, ab) => {
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/web/geraet/${geraet}/adb`);
    ws.binaryType = "arraybuffer";
    const bytes = new ReadableStream<Uint8Array>({
      start(c) {
        ws.onmessage = (e) => c.enqueue(new Uint8Array(e.data as ArrayBuffer));
        ws.onclose = () => {
          try {
            c.close();
          } catch {
            /* schon zu */
          }
        };
      },
    });
    const serializer = new AdbPacketSerializeStream();
    void serializer.readable.pipeTo(
      new WritableStream<Consumable<Uint8Array>>({
        write(stueck) {
          ws.send(stueck.value as Uint8Array<ArrayBuffer>);
          stueck.consume();
        },
        close() {
          ws.close();
        },
      }),
    );
    ws.onopen = () => auf({ readable: bytes.pipeThrough(new StructDeserializeStream(AdbPacket)), writable: serializer.writable, ws });
    ws.onerror = () => ab(new Error("Verbindung zum Server fehlgeschlagen"));
  });
}

/** Schritt mit Frist: lieber eine klare Meldung als ein stilles Hängen. */
function mitFrist<T>(p: Promise<T>, was: string, ms = 20_000): Promise<T> {
  return new Promise<T>((auf, ab) => {
    const t = setTimeout(() => ab(new Error(`${was} dauert zu lange (${ms / 1000} s). Bitte neu laden und nochmals versuchen.`)), ms);
    p.then(
      (w) => {
        clearTimeout(t);
        auf(w);
      },
      (f: unknown) => {
        clearTimeout(t);
        ab(f instanceof Error ? f : new Error(String(f)));
      },
    );
  });
}

async function starten(): Promise<void> {
  if (!/^[a-z2-7]{16}$/.test(geraet)) {
    zeigen("Unbekanntes Gerät");
    return;
  }
  if (!WebCodecsVideoDecoder.isSupported) {
    zeigen("Dieser Browser kann das Bild nicht dekodieren (WebCodecs fehlt).");
    return;
  }
  document.getElementById("titel")!.textContent = `Bildschirm ${geraet}`;
  zeigen("Bitte am Gerät erlauben …");
  const { readable, writable, ws } = await verbindungOeffnen();
  // Der Server verlangt zum Schlüssel eine passende Signatur (wie adb). Tango schickt einen frisch
  // erzeugten Schlüssel aber ohne Signatur: der erste Versuch in einem neuen Browser endete darum
  // sofort mit «Schlüssel ohne passende Signatur». Also den Schlüssel vorher anlegen.
  const speicher = new AdbWebCredentialStore("Rosenweg Debug");
  let schluesselDa = false;
  for await (const _ of speicher.iterateKeys()) {
    schluesselDa = true;
    break;
  }
  if (!schluesselDa) await speicher.generateKey();
  const transport = await AdbDaemonTransport.authenticate({
    serial: geraet,
    connection: { readable, writable },
    credentialStore: speicher,
  });
  const adb = new Adb(transport);
  document.getElementById("titel")!.textContent = `${transport.banner.model ?? geraet}`;
  // Jeden Schritt anzeigen: bleibt es hängen, sieht man wo (21.12.2026: «erlaubt», danach nichts).
  zeigen("Erlaubt – lade scrcpy …");
  const server = await fetch(BIN);
  if (!server.ok || !server.body) throw new Error(`scrcpy-server fehlt (HTTP ${server.status})`);
  zeigen("Erlaubt – übertrage scrcpy aufs Gerät …");
  await mitFrist(AdbScrcpyClient.pushServer(adb, server.body as unknown as ReadableStream<Uint8Array>), "Übertragen von scrcpy aufs Gerät");
  zeigen("Erlaubt – starte scrcpy auf dem Gerät …");
  const optionen = new AdbScrcpyOptionsLatest({ audio: false, control: true, maxSize: 1280, videoBitRate: 4_000_000, tunnelForward: true }, { version: VERSION });
  const client = await mitFrist(AdbScrcpyClient.start(adb, DefaultServerPath, optionen), "Start von scrcpy auf dem Gerät");
  void client.output.pipeTo(new WritableStream({ write: (z) => console.debug("scrcpy:", z) }));

  zeigen("Erlaubt – warte auf das Bild …");
  const video = await mitFrist(Promise.resolve(client.videoStream), "Das erste Bild");
  if (!video) throw new Error("kein Videostrom");
  const canvas = document.createElement("canvas");
  bild.replaceChildren(canvas);
  const renderer = WebGLVideoFrameRenderer.isSupported ? new WebGLVideoFrameRenderer(canvas) : new BitmapVideoFrameRenderer(canvas);
  const decoder = new WebCodecsVideoDecoder({ codec: video.metadata.codec, renderer });
  void video.stream.pipeTo(decoder.writable).catch(() => {});
  zeigen("verbunden");
  knoepfe.hidden = false;

  const steuerung = client.controller!;
  const zeiger = (e: PointerEvent, aktion: AndroidMotionEventAction) => {
    const r = canvas.getBoundingClientRect();
    const breite = decoder.width || canvas.width;
    const hoehe = decoder.height || canvas.height;
    void steuerung.injectTouch({
      action: aktion,
      pointerId: e.pointerType === "mouse" ? ScrcpyPointerId.Finger : BigInt(e.pointerId),
      pointerX: ((e.clientX - r.left) / r.width) * breite,
      pointerY: ((e.clientY - r.top) / r.height) * hoehe,
      videoWidth: breite,
      videoHeight: hoehe,
      pressure: aktion === AndroidMotionEventAction.Up ? 0 : 1,
      actionButton: 0,
      buttons: 0,
    });
  };
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    zeiger(e, AndroidMotionEventAction.Down);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (e.buttons !== 0 || e.pointerType !== "mouse") zeiger(e, AndroidMotionEventAction.Move);
  });
  canvas.addEventListener("pointerup", (e) => zeiger(e, AndroidMotionEventAction.Up));
  canvas.addEventListener("pointercancel", (e) => zeiger(e, AndroidMotionEventAction.Cancel));

  for (const k of knoepfe.querySelectorAll<HTMLButtonElement>("button[data-taste]")) {
    k.onclick = async () => {
      const keyCode = Number(k.dataset.taste) as AndroidKeyCode;
      for (const action of [AndroidKeyEventAction.Down, AndroidKeyEventAction.Up]) {
        await steuerung.injectKeyCode({ action, keyCode, repeat: 0, metaState: 0 });
      }
    };
  }
  document.getElementById("trennen")!.onclick = async () => {
    await client.close();
    await adb.close();
    ws.close();
    zeigen("getrennt");
    knoepfe.hidden = true;
    // zurück zur Übersicht (Stefan 21.12.2026)
    location.href = "/";
  };
  ws.addEventListener("close", () => {
    if (!stand.textContent?.startsWith("Fehler")) zeigen("Verbindung beendet (am Gerät abgelehnt oder getrennt)");
    knoepfe.hidden = true;
    decoder.dispose();
  });
}

starten().catch((f: unknown) => {
  console.error(f);
  zeigen(`Fehler: ${f instanceof Error ? f.message : String(f)}`);
});
