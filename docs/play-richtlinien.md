# Rosenweg Debug – Google-Play-Richtlinien

Stand: 20.12.2026. Hier steht, warum die App jede heikle Berechtigung braucht und was in der
Play Console anzugeben ist. Jede neue Berechtigung kommt mit Begründung hierher.

## Vordergrund-Dienst: `specialUse`

`FreigabeDienst` läuft, solange der grosse Schalter an ist, und hält den Tunnel zum Server sowie die
ADB-Verbindung zum eigenen Gerät offen.

| Geprüfte Typen | Warum nicht |
|---|---|
| `connectedDevice` | gedacht für externe Geräte (Bluetooth, USB, NFC, Wearables); hier verbindet sich das Gerät mit sich selbst und einem Server |
| `dataSync` | für Übertragungen mit Ende; ab Android 15 höchstens 6 Stunden am Tag – passt nicht zu «an, bis man ausschaltet» |
| `remoteMessaging` | für Nachrichten-Apps |
| `systemExempted` | nur für System-/VPN-Apps |

Darum `specialUse` mit Untertyp (Manifest):

```xml
<service android:name=".dienst.FreigabeDienst"
    android:foregroundServiceType="specialUse"
    android:exported="false">
    <property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
        android:value="remote_adb_support_session" />
</service>
```

**Text für die Play Console (Deklaration Vordergrund-Dienst, `specialUse`):**

> Rosenweg Debug lets our technical support team debug the user's own device remotely. When the user
> turns on the single main switch, a foreground service keeps a TLS tunnel to our support server and
> a local ADB connection to the device's own Wireless debugging (adbd) open. The session must stay
> active until the user turns it off; every incoming support connection is shown to the user and must
> be approved on the device. A persistent notification with a "Turn off" button is shown the whole
> time. No other foreground service type fits: there is no external device (connectedDevice), the
> session has no defined end (dataSync), and it is not messaging. Video: [Link zum Demo-Video].

Kein Start beim Hochfahren (`RECEIVE_BOOT_COMPLETED` wird nicht verwendet), kein Auto-Aus.

## Berechtigungen

| Berechtigung | Wozu | Play |
|---|---|---|
| `INTERNET` | Tunnel zum Server, Verbindung zu adbd auf `localhost` | normal |
| `ACCESS_NETWORK_STATE` | WLAN-Zustand für den Hinweis «Drahtlos-Debugging geht nur im WLAN» | normal |
| `CHANGE_WIFI_MULTICAST_STATE` | mDNS-Suche nach `_adb-tls-pairing`/`_adb-tls-connect` (`NsdManager`) | normal |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE` | siehe oben | Deklaration nötig |
| `POST_NOTIFICATIONS` (Android 13+) | Dauer-Benachrichtigung, Eingabe des Kopplungscodes, Bewilligungs-Anfragen («Erlauben» ab Android 12 nur entsperrt) | Laufzeit-Abfrage |
| `WRITE_SECURE_SETTINGS` | nur `adb_wifi_enabled` setzen, um Drahtlos-Debugging beim Einschalten bzw. nach WLAN-Wechsel wieder einzuschalten. Wird nie über Play erteilt, sondern einmal über die eigene ADB-Verbindung (`pm grant`), mit Wissen der Nutzer:in | Entwickler-Berechtigung, kein Formular |

Nicht verwendet: `USE_FULL_SCREEN_INTENT` (ab Android 14 nur noch für Wecker und Anrufe; Bewilligungen kommen als Heads-up-Benachrichtigung mit Knöpfen), Bedienungshilfen (`AccessibilityService`), `MediaProjection`, Standort,
`QUERY_ALL_PACKAGES`, Geräteadministrator. Die Bildschirmübertragung läuft über ADB (scrcpy) und ist
nur bei bewilligter Verbindung möglich.

## Datensicherheit (Data safety)

| Daten | Erhoben | Zweck | Weitergabe |
|---|---|---|---|
| Geräte-ID (eigener Schlüssel), Modell, Android-Version | ja | Zuordnung des festen Ports, Anzeige für die Technik | nein, nur eigener Server |
| Name des Rosenweg-Kontos | ja | Anzeige, wer das Gerät freigegeben hat | nein |
| Bildschirminhalt, Logs, Dateien | nur während einer am Gerät bewilligten Verbindung, nicht gespeichert | Fehlersuche durch die Technik | nein |

Verschlüsselung bei der Übertragung: ja (TLS). Löschung: Gerät in der Übersicht vergessen bzw. App
deinstallieren.

## Hinweise für die Prüfung

- Zielgruppe: Bewohner:innen der Siedlung Rosenweg und die eigene Technik; ein Prüfkonto für
  authentik wird in der Play Console unter «App-Zugriff» hinterlegt.
- Die App ändert nichts am Gerät, ohne dass die Nutzer:in den Schalter einschaltet und jede
  Verbindung einzeln erlaubt.
