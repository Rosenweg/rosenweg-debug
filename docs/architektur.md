# Rosenweg Debug – Architektur

Stand: 20.12.2026, Gerüst (Etappe 1). Auftrag und Entscheide: Stefan, 20.12.2026.

Rosenweg Debug ist eine **Android-App** mit einem einzigen Zweck: Das Gerät verbindet sich mit dem
Debug-Server der Siedlung und gibt sich dort über einen **festen, eindeutigen Port** frei. Die
Technik verbindet sich dann mit `adb connect debug.<intern>:<port>` (Shell, Logcat, Installieren)
oder schaut im Browser auf den Bildschirm. In der App gibt es **einen grossen Ein/Aus-Schalter** und
**kein automatisches Ausschalten** – nur von Hand.

## Inhalt

- [Entscheide](#entscheide)
- [Überblick](#überblick)
- [Gerät: ADB ohne Root](#gerät-adb-ohne-root)
- [Tunnel App ↔ Server](#tunnel-app--server)
- [Server](#server)
- [Bewilligung am Gerät](#bewilligung-am-gerät)
- [Anmeldung](#anmeldung)
- [Bildschirm im Browser](#bildschirm-im-browser)
- [Netz und Firewall](#netz-und-firewall)
- [Grenzen, die die App anzeigt](#grenzen-die-die-app-anzeigt)
- [Repo-Aufbau und Bauen](#repo-aufbau-und-bauen)
- [Etappen](#etappen)
- [Offene Punkte](#offene-punkte)

## Entscheide

| Punkt | Entscheid |
|---|---|
| Plattform | nur Android, Kotlin, Jetpack Compose, Rosenweg-Design (commons-rosenweg) |
| Freigabe | ADB komplett (Shell, Logcat, Installieren) **und** Bildschirm im Browser |
| Geräte | **alle** Android-Geräte, ohne Root, ohne Device Owner, minSdk 26 (Android 8) |
| Android 11+ | «Drahtlos-Debugging»; die App koppelt sich einmal selbst mit dem lokalen adbd |
| Android 8–10 | einmal `adb tcpip 5555` per USB nötig, danach Weiterleitung auf `localhost:5555` |
| Schalter | ein grosser Ein/Aus-Schalter, kein Auto-Aus |
| Server | neuer CT auf Rosenweg-pve2; fester Port je Gerät, gespeichert nach Geräte-ID |
| Erreichbarkeit der ADB-Ports | **ganzes GBT ausser Guest-Netz**, IPv4 **und** IPv6 (IPv6 nie abschalten); Regeln erst nach Rückfrage setzen |
| Schutz der Ports | **jede** eingehende ADB- oder Bildschirm-Verbindung muss am Gerät bewilligt werden (Dialog, 30 s, sonst abgelehnt) |
| Web-Übersicht | hinter authentik, nur Gruppe `technik` (bestätigt 21.12.2026) |
| Anmeldung des Geräts | Rosenweg-Konto (authentik) bzw. Rosenweg-Karte über das Modul `cloud`; keine neuen Passwörter/PINs |
| Play | tauglich; Vordergrund-Dienst `specialUse`, Begründungen in [play-richtlinien.md](play-richtlinien.md) |

Die Erweiterung «ganzes GBT ausser Guest» mit Bewilligung am Gerät kam am 20.12.2026 nach dem ersten
Auftrag (vorher: nur Technik-Netz/VPN).

**Abgrenzung zur Fernwartung der geteilten Telefone:** Die Telefone mit Rosenweg Gerät (Device Owner)
haben ihren eigenen adb-Tunnel über CT 148 «adb-zentrale» (`rw-adb`). Rosenweg Debug ist für **alle
anderen** Android-Geräte (private Handys, Tablets, Testgeräte) und braucht weder Device Owner noch
Root. Die beiden bleiben getrennt.

## Überblick

```
 Technik-PC (GBT, nicht Guest)                 CT rosenweg-debug (pve2)                    Android-Gerät
┌──────────────────────────┐   TCP :41xxx   ┌─────────────────────────────┐   WSS (443)   ┌──────────────────────────────┐
│ adb connect ct:41xxx     │───────────────▶│ ADB-Endpunkt je Gerät        │◀─────────────│ Rosenweg Debug               │
│ (normales adb, eigener   │                │  - spielt adbd bis AUTH      │  ausgehend    │  FreigabeDienst (FGS)        │
│  ADB-Schlüssel)          │                │  - hält an, fragt das Gerät  │  vom Gerät    │  - Tunnel-Client             │
└──────────────────────────┘                │  - Streams ↔ Tunnel-Kanäle   │               │  - Bewilligungs-Dialog       │
 Browser (authentik: technik)               │ Web-Übersicht + Bildschirm   │               │  - ADB-Client (libadb)       │
┌──────────────────────────┐   HTTPS/WSS    │ Port-Register (SQLite)       │               │      │ TLS, gekoppelt        │
│ Geräteliste, Bildschirm  │───────────────▶│ authentik: OIDC (Web),       │               │      ▼                       │
│ (Tango/scrcpy im Browser)│                │  Token-Prüfung (Gerät)       │               │  adbd (localhost)            │
└──────────────────────────┘                └─────────────────────────────┘               └──────────────────────────────┘
```

Das Gerät baut die Verbindung **immer selbst nach aussen** auf (WSS über 443). Das Gerät braucht
deshalb keine eingehende Verbindung, keine Portweiterleitung und keine feste Adresse; es geht auch
hinter NAT und im Mobilfunk wie im WLAN. Nur der lokale adbd ist auf das WLAN
angewiesen (siehe [Grenzen](#grenzen-die-die-app-anzeigt)).

**Das Gerät muss nicht im GBT bzw. Rosenweg-Netz sein** (Stefan 21.12.2026): Der Tunnel geht an
`wss://debug.rosenweg4303.ch` (Cloudflare, von aussen erreichbar). App-Texte und Logik setzen kein
bestimmtes Netz voraus; für Drahtlos-Debugging genügt irgendein WLAN.

## Gerät: ADB ohne Root

### Android 11 und neuer: Drahtlos-Debugging

Android 11 bringt «Drahtlos-Debugging»: adbd lauscht per TLS auf einem zufälligen Port und nimmt
nur gekoppelte Schlüssel an. Die App ist selbst ein ADB-Client und koppelt sich **einmal** mit dem
eigenen Gerät – so wie Shizuku oder LADB:

1. Die App führt durch die Entwickleroptionen (Knöpfe öffnen die richtigen Einstellungsseiten).
2. Nutzer:in tippt «Gerät über Kopplungscode koppeln». Android zeigt einen sechsstelligen Code.
3. Die App sucht den Kopplungsdienst per mDNS (`_adb-tls-pairing._tcp`, `NsdManager`) und zeigt eine
   **Benachrichtigung mit Antwortfeld** (`RemoteInput`). Der Code wird dort eingetippt, ohne die
   Einstellungsseite zu verlassen (die schliesst den Kopplungsdialog sonst).
4. Kopplung per SPAKE2 + TLS (Bibliothek `libadb-android`, mit Conscrypt). Der App-Schlüssel
   (RSA 2048, im App-Speicher, nicht exportierbar) ist danach in adbd hinterlegt.
5. Für die Verbindung sucht die App `_adb-tls-connect._tcp` per mDNS und verbindet sich per TLS auf
   `localhost:<port>` (Port wechselt bei jedem Einschalten des Drahtlos-Debuggings). Die Suche macht
   die App selbst (`AdbSuche`, bis 15 s), nicht `connectTls` von libadb: dessen Suche warf auf dem
   Xoro-Tablet (Android 13) nach 10 s eine `InterruptedException`, die die App beendete.

**LAN-Weg (ab 0.1.2):** Drahtlos-Debugging gibt es nur im WLAN; Android schaltet es ohne WLAN ab.
Ist die App einmal per Drahtlos-Debugging verbunden, öffnet sie über die eigene ADB-Verbindung den
Dienst `tcpip:5555` (wie `adb tcpip 5555`). adbd startet neu und lauscht bis zum nächsten Neustart
zusätzlich auf Port 5555; die App verbindet sich danach lokal über `127.0.0.1:5555` – das geht auch
über LAN ohne WLAN. Nach einem Neustart braucht es einmal kurz WLAN. Port 5555 ist dann auch im LAN
des Geräts offen; anmelden kann sich dort nur ein bewilligter ADB-Schlüssel (fremde lösen am Gerät
die Abfrage «USB-Debugging zulassen?» aus). Entscheid Stefan 21.12.2026.

**Selbst einschalten:** Über die eigene ADB-Verbindung erteilt sich die App einmal
`WRITE_SECURE_SETTINGS` (`pm grant ch.rosenweg4303.debug android.permission.WRITE_SECURE_SETTINGS`).
Danach kann sie beim Einschalten des grossen Schalters `adb_wifi_enabled` selbst setzen und das
Drahtlos-Debugging nach einem Netzwechsel wieder einschalten, solange das Gerät im (selben oder
einem anderen) WLAN ist. Ohne dieses Recht zeigt die App den Weg in die Entwickleroptionen.

### Android 8 bis 10: einmal per USB

Hier gibt es kein Drahtlos-Debugging. Die Technik schliesst das Gerät einmal per USB an und ruft
`adb tcpip 5555` auf. adbd lauscht dann **ohne TLS** auf `5555`, bis das Gerät neu startet. Die
App verbindet sich auf `localhost:5555` und meldet sich mit ihrem RSA-Schlüssel an; Android zeigt
**einmal** «USB-Debugging zulassen?» für den Schlüssel der App («Immer zulassen» ankreuzen). Die App
erklärt das Schritt für Schritt und sagt klar, dass es nach jedem Neustart wieder nötig ist.

Auch auf Android 11+ wird `localhost:5555` versucht, falls Drahtlos-Debugging nicht geht (z. B. ohne
WLAN, aber nach `adb tcpip`).

### Die App terminiert ADB

Die App hält **eine** ADB-Verbindung zu adbd (TLS bzw. RSA-Anmeldung) und öffnet darauf je Bedarf
Streams (`shell:…`, `sync:`, `exec:…`, `localabstract:scrcpy`, …). Kopplung, TLS und RSA-Anmeldung
bleiben in der App. Zum Server gehen nur **ADB-Streams** (Dienstname + Bytes). Der Server spricht
gegenüber dem Technik-adb wieder normales ADB. So sieht die Technik ein ganz normales ADB-Gerät,
ohne selbst gekoppelt zu sein, und der App-Schlüssel verlässt das Gerät nie.

Weitergereicht wird auf Stream-Ebene (nicht Paket für Paket), weil beide Strecken (Technik ↔
Server, App ↔ adbd) eigene ADB-Transporte mit eigener Flusssteuerung (`OKAY`, `delayed_ack`) und
eigenen Stream-IDs haben. Die Merkmalliste (`features`) im CNXN des Servers ist die Schnittmenge aus
dem, was adbd meldet, und dem, was der Server-Transport kann (`delayed_ack` nicht).

### Vordergrund-Dienst

`FreigabeDienst` läuft nur, solange der Schalter an ist, mit dauerhafter Benachrichtigung
(«Gerät freigegeben – Port 41xxx», Knopf «Ausschalten»). Typ `specialUse` (Android 14+), Begründung
siehe [play-richtlinien.md](play-richtlinien.md). Kein Auto-Aus; nach einem Neustart des Geräts ist
der Schalter aus (bewusst: kein Start beim Hochfahren).

## Tunnel App ↔ Server

Eine WebSocket-Verbindung über TLS (`wss://debug.rosenweg4303.ch/geraet/tunnel`), vom Gerät
aufgebaut, Anmeldung per Bearer-Token (siehe [Anmeldung](#anmeldung)). Darin laufen viele Kanäle;
jeder Kanal ist ein ADB-Stream. Binäre WebSocket-Nachrichten, ein Rahmen je Nachricht:

```
+--------+----------------+-----------------------+
| Typ u8 | Kanal u32 (BE) | Nutzdaten (Rest)      |
+--------+----------------+-----------------------+
```

| Typ | Name | Richtung | Kanal | Nutzdaten |
|---|---|---|---|---|
| `0x01` | `OEFFNEN` | Server → App | neuer Stream | u32 Sitzung (BE) + UTF-8 ADB-Dienstname, z. B. `shell,v2,raw:logcat` |
| `0x02` | `OFFEN` | App → Server | Stream | leer: adbd hat den Stream angenommen |
| `0x03` | `DATEN` | beide | Stream | Bytes des Streams, höchstens 256 KiB |
| `0x04` | `GUTHABEN` | beide | Stream | u32: so viele Bytes darf die Gegenseite **zusätzlich** schicken (Start je Richtung 1 MiB) |
| `0x05` | `ZU` | beide | Stream | optional UTF-8-Grund |
| `0x10` | `ANFRAGE` | Server → App | Sitzung | JSON-Bewilligungsanfrage (siehe [Bewilligung](#bewilligung-am-gerät)) |
| `0x11` | `ANTWORT` | App → Server | Sitzung | JSON `{"erlaubt":true}` bzw. `false` |
| `0x12` | `SITZUNG_ENDE` | Server → App | Sitzung | leer: Verbindung der Technik zu Ende oder Frist abgelaufen |
| `0x20` | `HALLO` | App → Server | 0 | JSON, siehe unten |
| `0x21` | `WILLKOMMEN` | Server → App | 0 | JSON `{"port":41003,"geraeteId":"…","zeit":…}` |
| `0x22` | `ZUSTAND` | App → Server | 0 | JSON `{"adb":"tls"\|"5555"\|"keiner"}` |
| `0x23` | `HERAUSFORDERUNG` | Server → App | 0 | 32 Zufallsbytes, gleich nach dem Verbindungsaufbau |

Kanalnummern für Streams und Sitzungen vergibt der Server (aufsteigend, je Tunnel eigener Zähler,
nie 0); `0` ist für Steuerrahmen. Ablauf:

1. App öffnet den WebSocket (Bearer-Token), Server schickt `HERAUSFORDERUNG`.
2. App antwortet mit `HALLO`:
   ```json
   {"version":1,"schluessel":"<SPKI, Base64>","signatur":"<ECDSA-SHA256 DER, Base64>",
    "app":"0.2.0","android":"14","sdk":34,"hersteller":"Google","modell":"Pixel 7",
    "produkt":"panther","geraet":"panther","adb":"tls","merkmale":["shell_v2","cmd","stat_v2"]}
   ```
   Signiert wird `HERAUSFORDERUNG ‖ "rosenweg-debug-hallo"` mit dem Geräteschlüssel. Der Server
   prüft die Signatur, bildet die Geräte-ID aus dem Schlüssel und antwortet mit `WILLKOMMEN`.
   Ohne gültiges `HALLO` binnen 10 s schliesst er den Tunnel.
3. Danach Sitzungen (`ANFRAGE`/`ANTWORT`/`SITZUNG_ENDE`) und Streams (`OEFFNEN` … `ZU`).

**Doppelte Sicherung:** Die App nimmt `OEFFNEN` nur für eine Sitzung an, die sie selbst erlaubt hat
und die noch nicht beendet ist; sonst antwortet sie sofort mit `ZU`. Damit reicht auch ein fehlerhafter
oder fremd gesteuerter Server nichts an adbd weiter, ohne dass am Gerät erlaubt wurde. Beim Ausschalten
oder Trennen des Tunnels verfallen alle Sitzungen.

**Flusssteuerung:** Jede Seite darf je Stream nur so viele `DATEN`-Bytes schicken, wie sie Guthaben
hat (Start 1 MiB). Wer Daten weitergegeben hat (an adbd bzw. an den adb der Technik), schickt das
verbrauchte Guthaben mit `GUTHABEN` zurück.

Lebenszeichen über WebSocket-Ping alle 20 s; nach 60 s ohne Antwort gilt der Tunnel als getrennt.
Die App verbindet sich mit wachsender Pause (1 s … 60 s) neu, solange der Schalter an ist. Die genaue
Form ist in `server/src/tunnel/rahmen.ts` und `android/app/src/main/kotlin/…/tunnel/Rahmen.kt` (je mit
Tests) festgehalten und muss in beiden gleich bleiben.

## Server

TypeScript auf Node.js 26 (LTS), ein Prozess (`rosenweg-debug.service`, eigener Benutzer, kein
Root). Bausteine:

| Baustein | Aufgabe |
|---|---|
| `tunnel/` | WSS-Endpunkt `/geraet/tunnel`, Rahmen, Kanäle, Guthaben |
| `adb/` | ADB-Transport gegenüber dem Technik-adb: `CNXN`, `AUTH` (spielt adbd), `OPEN`/`OKAY`/`WRTE`/`CLSE` ↔ Tunnel-Kanäle |
| `register/` | SQLite (`/var/lib/rosenweg-debug/register.db`): Geräte-ID → fester Port, Name, letzte Sicht, angemeldete Person |
| `web/` | Übersicht (Geräteliste, Status, Port, «Bildschirm») und Browser-ADB über WSS |
| `anmeldung/` | OIDC-Login für das Web (authentik), Prüfung der Geräte-Token (Website `/api/auth/me`) |

**Ports:** Bereich `41000–41999` (in `ct/` einstellbar). Ein Gerät bekommt beim ersten `HALLO`
den kleinsten freien Port und behält ihn für immer (auch wenn es lange weg war). Freigegeben wird
ein Port nur von Hand in der Web-Übersicht («Gerät vergessen»). Der Server lauscht auf einem
Port nur, solange das Gerät verbunden ist; sonst ist der Port zu (Verbindung abgelehnt).

**Geräte-ID:** Die App erzeugt beim ersten Start einen ECDSA-P-256-Schlüssel im Android-Keystore
(nicht exportierbar, geht ab Android 6). Die Geräte-ID sind die ersten 16 Zeichen von
Base32(SHA-256(SPKI)) (RFC 4648, klein, ohne `=`). Beim `HALLO` signiert die App die
Server-Herausforderung, sodass niemand mit fremder ID einen Port «übernehmen» kann. Nach einer
Neuinstallation gibt es eine neue ID und einen neuen Port (alter Eintrag bleibt, bis die Technik ihn
vergisst).

**Verbindung der Technik (`adb connect ct:41xxx`):**

1. Technik-adb schickt `CNXN`. Der Server antwortet wie adbd mit `AUTH TOKEN`.
2. Der adb antwortet mit Signaturen und schliesslich `AUTH RSAPUBLICKEY`. Der Server prüft, dass
   eine der Signaturen zum Schlüssel passt (Besitznachweis), und bildet den Fingerabdruck
   (MD5, wie Android ihn zeigt).
3. Der Server **hält die Verbindung an** und schickt `ANFRAGE` an die App (Quell-IP, Fingerabdruck).
4. Erst nach «Erlauben» antwortet der Server mit `CNXN` (Banner
   `device::ro.product.name=…;ro.product.model=…;ro.product.device=…;features=…` aus dem `HALLO`,
   ohne `delayed_ack`). Ab jetzt wird jeder `OPEN` zu einem Tunnel-Stream dieser Sitzung. Bei «Ablehnen» oder nach 30 s ohne Antwort schliesst der Server die
   TCP-Verbindung; adbd hat nie etwas davon gesehen.

Mehrere Technik-Verbindungen gleichzeitig gehen; jede wird einzeln bewilligt. Bis zur Bewilligung
geht über den Tunnel nichts ausser `ANFRAGE` (Test `e2e.test.ts`). Der Technik-adb zeigt in dieser
Zeit «failed to authenticate» (wie bei einem echten Gerät mit offenem Dialog); nach «Erlauben»
genügt `adb wait-for-device`.

**Web-Anmeldung:** authentik-Provider «rosenweg-debug», vertraulicher OIDC-Client, Redirect-URI
`https://debug.rosenweg4303.ch/anmelden/zurueck`, Scopes `openid profile email` (Claim `groups`
aus dem Profil). Danach signiertes Cookie (HttpOnly, Secure, SameSite=Lax, 8 h). Ohne Client-Geheimnis
und Sitzungsschlüssel (beide per ansible-vault/extra-vars) bleibt nur die Web-Übersicht aus;
Tunnel und ADB-Ports laufen.

## Bewilligung am Gerät

Vorgabe: Solange niemand am Gerät erlaubt, wird **nichts** an adbd weitergereicht.

- Jede neue Verbindung (adb über den Port oder Bildschirm/ADB aus dem Browser) löst eine
  `ANFRAGE` aus:

  ```json
  {"art":"adb","quelle":"[2001:db8::12]:53122","fingerabdruck":"a1:b2:…","benutzer":null,"schluesselName":"Claude (th1)","schluesselKommentar":"claude@th1","frist":30}
  {"art":"bildschirm","quelle":"10.0.20.15","fingerabdruck":null,"benutzer":"Erika Muster (technik)","frist":30}
  ```

- Die App zeigt eine Heads-up-Benachrichtigung (eigener Kanal, hohe Wichtigkeit) und, wenn die App
  offen ist, einen Dialog: Art, Quell-IP, Fingerabdruck des ADB-Schlüssels, authentik-Benutzer (falls
  bekannt), Knöpfe **Erlauben** / **Ablehnen**, Restzeit.
- `schluesselName` ist der in der Web-Übersicht hinterlegte Name zum Fingerabdruck (verlässlich, der
  Besitz des Schlüssels ist bewiesen); `schluesselKommentar` steht im Schlüssel selbst und ist frei
  wählbar, die App zeigt ihn als «nicht geprüft».
- **Bremse** (nur ADB-Port): Endet eine Anfrage ohne Erlaubnis, nimmt der Server von diesem Schlüssel
  für dieses Gerät fünf Minuten keine neue an (adb verbindet sich sonst von selbst endlos neu). Je
  Schlüssel und Gerät ist höchstens eine Anfrage offen. Aufheben: Web-Übersicht.
- Ohne Antwort nach 30 s: abgelehnt. Die Frist zählt der **Server** (die App zeigt sie nur an).
- Eine Bewilligung gilt für **diese eine** TCP- bzw. Browser-Verbindung, bis sie endet. Es gibt (in
  Etappe 1) kein «immer erlauben».
- Erlaubte und abgelehnte Anfragen stehen mit Zeit in einer kurzen Liste in der App und im
  Server-Protokoll.

`USE_FULL_SCREEN_INTENT` wird nicht verwendet (ab Android 14 nur noch für Wecker und Anrufe); die
Knöpfe stehen direkt in der Benachrichtigung, ein Tipp darauf öffnet den Dialog mit allen Angaben.

## Anmeldung

**Gerät:** Die App nutzt das Modul `cloud` aus commons-rosenweg (`RosenwegAnmeldeSchirm`,
`RosenwegAnmeldung.zugangsToken`): Rosenweg-Konto (authentik, öffentlicher Client mit PKCE) oder
Rosenweg-Karte. Das Zugangs-Token geht beim Tunnel-Aufbau als `Authorization: Bearer` mit. Der
Server prüft es wie die Telefonanlage über die Website-API `GET /api/auth/me` (gilt für
authentik-Token und Karten-Sitzungen `rw_app_…` gleich) und merkt sich das Ergebnis höchstens
5 Minuten. Keine neuen Passwörter oder PINs. Wer angemeldet ist,
steht in der Übersicht beim Gerät. Läuft das Token ab, holt die App per Refresh-Token ein neues und
verbindet neu.

**Web:** OIDC-Anmeldung (Code-Flow mit PKCE) gegen authentik, eigener Provider/Application
«Rosenweg Debug». Zugelassen nur Mitglieder der Gruppen aus `RW_DEBUG_GRUPPEN` (nur `technik`,
bestätigt 21.12.2026). Sitzung
als signiertes, `HttpOnly`-Cookie.

**Technik-adb:** Kein Konto nötig – geschützt durch Netz (GBT ohne Guest) und die Bewilligung am
Gerät. Der Fingerabdruck im Dialog macht sichtbar, wer (welcher Schlüssel) sich verbindet.

## Bildschirm im Browser

Die Web-Übersicht nutzt **Tango** (`@yume-chan/adb`, `@yume-chan/adb-scrcpy`,
`@yume-chan/scrcpy-decoder-webcodecs`, MIT) direkt im Browser. Der Browser spricht über eine
WSS-Verbindung zum Server (Cookie-Sitzung, nur Gruppe technik) «öffne Stream X», der Server reicht das
wie beim Port als Tunnel-Kanal weiter (Bewilligung am Gerät mit dem authentik-Namen). Tango schiebt
`scrcpy-server` über `sync:` aufs Gerät, startet es über `shell:` und dekodiert das H.264-Bild per
WebCodecs. Tippen/Wischen im Browser geht über den scrcpy-Steuerkanal. `scrcpy-server` (3.3.3,
passend zu `@yume-chan/adb-scrcpy`) lädt `server/scripts/scrcpy-server.mjs` beim Bauen aus dem
offiziellen Release und prüft die SHA-256 (statt `@yume-chan/fetch-scrcpy-server`, dessen
Entpacker kritische Audit-Befunde hat).

ws-scrcpy wurde verworfen: seit Jahren ohne Pflege und braucht einen adb-Server auf dem CT.

## Netz und Firewall

| Was | Erreichbar aus | Protokoll |
|---|---|---|
| `443` Tunnel (`/geraet/tunnel`) | überall, wo die Geräte sind (über Edge-Traefik wie die anderen Rosenweg-Dienste) | HTTPS/WSS |
| `443` Web-Übersicht | GBT, hinter authentik (Gruppe technik) | HTTPS/WSS |
| `41000–41999` ADB-Ports | **ganzes GBT ausser Guest-Netz**, IPv4 und IPv6, Name `debug-adb.rosenweg4303.ch` (nur intern) | TCP |

- Der CT bekommt eine IPv4- **und** eine IPv6-Adresse; IPv6 wird nie abgeschaltet. Jede Regel gibt
  es doppelt (`ip` und `ip6`) in einer `inet`-Tabelle von nftables.
- Die Netzlisten stehen in `ct/` als Variablen, gelesen aus der UDM (21.12.2026): IPv4 `100.64.0.0/16`
  (alle «corporate»-Netze) und die WireGuard-Netze `192.168.9.0/24`, `192.168.14.0/24`; IPv6
  `2a02:16a:1400::/56` (Prefix Delegation). Gesperrt vor allem anderen: Guest `192.168.2.0/24` und
  `2a02:16a:1400:10::/64`.
- Traefik reicht die ADB-Ports **nicht** weiter; sie gehen direkt auf den CT. Darum zwei Namen:
  `debug.rosenweg4303.ch` (Edge, auch intern) und `debug-adb.rosenweg4303.ch` (nur UDM-DNS, direkt CT 154).
- Auf der UDM (Zonen-Firewall) je Gebäude-Zone und `Vpn` eine Regel «… → Rosenweg Debug ADB» mit
  «(IPv6)»-Schwester (Objekte «Rosenweg Debug IPv4/IPv6», «Rosenweg Debug ADB»); `Hotspot` hat keine.
- Die Quell-IP in der Bewilligung nimmt der Server aus `X-Real-Ip` nur, wenn die Verbindung von der Edge
  (`RW_DEBUG_PROXYS`, Vorgabe `100.64.2.40`) kommt; sonst die Socket-Adresse.

## Grenzen, die die App anzeigt

Die App sagt auf dem Hauptschirm ehrlich, was geht und was nicht:

- **Android 11+:** Drahtlos-Debugging geht **nur im WLAN**. Bei Netzwechsel oder WLAN-Verlust schaltet
  Android es aus. Mit `WRITE_SECURE_SETTINGS` schaltet die App es im nächsten WLAN selbst wieder ein,
  sonst zeigt sie «Drahtlos-Debugging ist aus – bitte einschalten».
- **Android 8–10:** `adb tcpip 5555` per USB ist nach **jedem Neustart** wieder nötig.
- Der Tunnel selbst geht auch über Mobilfunk, aber ohne lokalen adbd kann nichts weitergereicht werden;
  das Gerät erscheint dann in der Übersicht als «verbunden, ADB nicht bereit».
- Solange der Schalter an ist, läuft eine Benachrichtigung und es kostet etwas Akku.
- Entwickleroptionen müssen an sein (Android verlangt das für jede Art von ADB).

## Repo-Aufbau und Bauen

```
android/   Gradle-Projekt der App (Kotlin, Compose, commons-rosenweg)
server/    Server und Web-Übersicht (TypeScript, Node.js 26)
ct/        Einrichtung des CT (Ansible-Rolle + Skript für den CT auf pve2)
docs/      diese Doku, Play-Richtlinien
```

- App: `cd android && ./gradlew assembleDebug` (JDK 25, Kotlin-Strategie `daemon`).
- Server: `cd server && npm ci && npm test && npm run build`.
- Gebaut wird nur, was sich geändert hat (CI je Pfad, folgt in Etappe 2).

## Etappen

1. **Gerüst** (dieser Stand): Repo, Architektur, App mit Schalter/Einstellungen/Über, Dienst-Gerüst,
   Tunnel-Rahmen in Kotlin und TypeScript mit Tests, Server-Gerüst, CT-Rolle ohne Firewall-Netze.
2. **ADB im Gerät:** Kopplung (mDNS, Benachrichtigungs-Antwort), TLS-Verbindung, `5555`-Weg,
   Selbst-Erteilung `WRITE_SECURE_SETTINGS`, Bewilligungs-Dialog.
3. **Server:** Tunnel, ADB-Transport mit AUTH-Spiel und Anhalten, Port-Register, Web-Übersicht mit
   authentik, Browser-Bildschirm.
4. **CT auf pve2** – erledigt 21.12.2026: CT 154, authentik, Traefik, DNS, UDM-Regeln (siehe `ct/README.md`).
5. **Test** auf echten Geräten (Android 8, 10, 11, 14, 16), dann Katalog/Play.

## Offene Punkte

- **Über-Seite:** commons-rosenweg leitet den Quelltext-Link aus dem Paketnamen ab
  (`github.com/Rosenweg/debug-rosenweg`); für `rosenweg-debug` braucht `RosenwegUeber.quelltext`
  einen Eintrag (kleiner commons-PR, mit Etappe 2).
