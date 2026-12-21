# Rosenweg Debug

Android-App der Rosenweg-Technik: Ein grosser Schalter gibt das Gerät für die Fehlersuche frei. Die App
verbindet sich mit dem Debug-Server der Siedlung; dort bekommt das Gerät einen **festen Port**, über den
die Technik mit `adb connect` (Shell, Logcat, Installieren) oder im Browser (Bildschirm) arbeiten kann.
Jede einzelne Verbindung muss am Gerät erlaubt werden. Ohne Root, ohne Device Owner, für alle
Android-Geräte ab Android 8.

| Ordner | Inhalt |
|---|---|
| [`android/`](android/) | App (Kotlin, Jetpack Compose, commons-rosenweg) |
| [`server/`](server/) | Server und Web-Übersicht (TypeScript, Node.js 26) |
| [`ct/`](ct/) | Einrichtung des CT auf Rosenweg-pve2 (Skript + Ansible) |
| [`docs/`](docs/) | [Architektur](docs/architektur.md), [Play-Richtlinien](docs/play-richtlinien.md) |

Stand: Etappe 1 (Gerüst). Was folgt: [docs/architektur.md › Etappen](docs/architektur.md#etappen).

## Bauen

```sh
# App (JDK 25)
cd android && ./gradlew testDebugUnitTest assembleDebug lintDebug

# Server (Node.js 26)
cd server && npm ci && npm test && npm run build
```

commons-rosenweg kommt aus GitHub Packages (`gpr.user`/`gpr.key` in `~/.gradle/gradle.properties`)
oder aus `mavenLocal()`.

## Lizenz

GNU General Public License v3.0 oder neuer, siehe [LICENSE](LICENSE). Das App-Symbol nutzt das
Material Symbol «bug_report» (Apache-2.0).
