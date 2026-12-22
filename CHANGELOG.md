# Änderungen

## 0.1.7

- Solange jemand zugreift, steht es fest in der Benachrichtigungsleiste des Geräts («Bildschirm wird
  gerade übertragen» bzw. «Die Technik ist gerade verbunden», mit Name oder Quelle). Die Meldung
  lässt sich nicht wegwischen und verschwindet, wenn die letzte Sitzung endet.
- Die Anfrage am Gerät zeigt, wer sich verbinden will: den am Server hinterlegten Namen des
  ADB-Schlüssels («bekannter Schlüssel»), sonst den Namen, den der Schlüssel selbst nennt («nicht
  geprüft»). Namen vergibt die Technik in der Web-Übersicht unter «Schlüssel der Technik».
- Server: Bremse gegen Dauer-Anfragen. Wird eine ADB-Anfrage nicht erlaubt, ruhen weitere desselben
  Schlüssels an dieses Gerät fünf Minuten (in der Web-Übersicht aufhebbar).
- Web, Bildschirm: Der erste Versuch in einem neuen Browser endete sofort («Schlüssel ohne passende
  Signatur»): Der Browser schickte seinen frisch erzeugten Schlüssel ohne Signatur. Der Schlüssel
  wird jetzt vorher angelegt.
- Web, Bildschirm: «Trennen» führt zurück zur Geräteübersicht.

## 0.1.6

- Hänger nach der Kopplung behoben (Samsung, Android 17): Beim Umschalten auf Port 5555 startet
  adbd neu; libadb wartete dann ewig, der Dienst prüfte nichts mehr und zeigte weiter «noch nicht
  gekoppelt». Jetzt mit Frist in eigenem Faden, danach wird die alte Verbindung verworfen und neu
  über Port 5555 verbunden.
- Kopplungs-Benachrichtigung verschwindet nach erfolgreicher Kopplung (eine späte mDNS-Meldung
  zeigte sie wieder an).
- Texte nennen den Samsung-Namen «Debugging über WLAN» und sagen, dass man den Code merken und in
  der heruntergezogenen Benachrichtigung eingeben muss.

## 0.1.5

- Geführte Einrichtung: Karte «Einrichtung (x von n erledigt)» mit den offenen Schritten und je
  einem Knopf: Entwickleroptionen (öffnet «Telefoninfo», 7× Build-Nummer), Drahtlos-Debugging bzw.
  USB-Debugging (Android 8–10), einmal koppeln, ADB-Zeitlimit aus (nach der Kopplung per Knopf
  direkt), Ausnahme bei «Bitte nicht stören». Jeder Schritt wird aus den Einstellungen erkannt; die
  Karte verschwindet, wenn alles erledigt ist. Ersetzt die eigene «Nicht stören»-Karte aus 0.1.3.

## 0.1.4

- Absturz auf Android 14+ behoben (Samsung, Android 17): Lieferte NsdManager nach dem Ende der
  Port-Suche noch eine Antwort, war der Ausführer schon zu (`RejectedExecutionException` auf dem
  NSD-Thread). Antworten laufen jetzt direkt, offene Auflösungen werden am Ende abgemeldet, späte
  Funde still verworfen. Gefunden über den neuen Absturzbericht.

## 0.1.3

- Hinweis bei «Bitte nicht stören»: Dann erscheint eine Verbindungsanfrage aus dem Hintergrund nicht
  als Pop-up (nur still in der Leiste) und verfällt. Die App zeigt das an und öffnet mit einem Knopf
  die Einstellung des Kanals «Verbindungsanfragen», wo man «Bitte nicht stören» ignorieren erlaubt.

## 0.1.2

- LAN-Weg (Android 11+): Ist die App einmal per Drahtlos-Debugging verbunden, schaltet sie adbd
  zusätzlich auf Port 5555 (wie `adb tcpip 5555`) und verbindet sich darüber. Das geht auch über LAN
  ohne WLAN, bis zum nächsten Neustart. Anzeige «Weg zu ADB: Port 5555 (auch über LAN)».
- Absturzbericht: Ein Absturz wird gemerkt (Fehlerart und Codestellen, ohne Meldungstext); beim
  nächsten Start fragt die App, ob er über «Problem melden» an die Technik gehen soll.
- Roter Hinweis «Gerade kein WLAN» nur noch, wenn ADB wirklich nicht geht – nicht mehr, wenn die
  Technik über LAN (Port 5555) verbunden ist oder die App noch verbindet.
- Hinweis auf «Zeitlimit für ADB-Autorisierung deaktivieren».
- Commons 7.1.3-rosenweg.25: kein Fossify-Dialog «fake version» mehr (dunkler Dialog mit rotem OK).

## 0.1.1

- Absturz beim Einschalten behoben (Xoro-Tablet, Android 13): Fand die mDNS-Suche von libadb den
  Port des Drahtlos-Debuggings nicht in 10 s, beendete eine `InterruptedException` die App. Die App
  sucht den Port jetzt selbst (bis 15 s, Android 14+ mit `registerServiceInfoCallback`), Fehler beim
  Verbinden werden zu «nicht erreichbar», Dienst und Tunnel fangen Unerwartetes ab.
- «Gerade kein WLAN» stimmt jetzt: laufend über einen NetworkCallback statt einmal `activeNetwork`
  beim Start (das war direkt nach dem Start oder mit VPN/LAN falsch).
- Texte: Das Gerät muss nicht im Rosenweg-Netz sein, der Tunnel läuft über das Internet.
- Tablet quer: Inhalt mittig auf lesbarer Breite, AUS-Kreis mit Rand.
- `pm grant`: das Ende der Shell («Stream closed») gilt nicht mehr als Fehler.

## Unveröffentlicht

- Gerüst: Architektur, App mit grossem Schalter, Vordergrund-Dienst (specialUse), Einstellungen und
  Über-Seite im Rosenweg-Design, Tunnel-Rahmen (Kotlin/TypeScript) mit Tests, Server-Gerüst, CT-Rolle.
