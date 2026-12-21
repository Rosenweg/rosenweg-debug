# CT «rosenweg-debug» (Rosenweg-pve2)

**Eingerichtet am 21.12.2026** (Freigabe Stefan): **CT 154** auf pve2 (HA, onboot), `100.64.2.72/24`,
`2a02:16a:1400:9::72/64`, Debian 13, Node 26. Dienst `rosenweg-debug` (systemd), Daten `/var/lib/rosenweg-debug`.

| Was | Wo |
|---|---|
| Web + Tunnel | `https://debug.rosenweg4303.ch` → Edge-Traefik (CT 245, Router `debug-rw4303`) → `100.64.2.72:8080` |
| ADB-Ports | `debug-adb.rosenweg4303.ch:41000–41999`, **nur intern** (UDM-DNS A `.72` / AAAA `::72`), direkt auf den CT |
| Interner DNS (UDM) | `debug` → `.40` / `::40` (Edge, wie alle Frontends); `debug-adb` → `.72` / `::72` |
| Cloudflare | **offen:** CNAME `debug` → `kooperation`, proxied (wie `passwort`) – bis dahin nur intern erreichbar |
| authentik | Blueprint [`authentik-rosenweg-debug.yaml`](authentik-rosenweg-debug.yaml) (CT 114), Gruppe `technik` |
| UDM-Firewall | Gruppen «Rosenweg Debug IPv4/IPv6», Portgruppe «Rosenweg Debug ADB»; je Zone Rosenweg 1–18 und Vpn eine Regel «… → Rosenweg Debug ADB» plus «(IPv6)»-Schwester, Ziel Zone Kooperation. Keine Regel aus Hotspot (Guest). |
| Geheimnisse | `rw_debug_oidc_client_secret`, `rw_debug_sitzung_schluessel` – nie im Repo, beim Ausrollen per `-e @<datei>` |

Neu ausrollen: `(cd server && npm ci && npm run build) && cd ct/ansible && ansible-playbook -i inventar.yml playbook.yml -e @<geheim.yml>`.

Ersteinrichtung (zum Nachbauen):

1. CT anlegen (auf pve2, zuerst ohne `--wirklich` ansehen):
   ```sh
   ct/ct-anlegen.sh <ct-nr> <ipv4> <ipv6>
   ct/ct-anlegen.sh <ct-nr> <ipv4> <ipv6> --wirklich
   ```
2. Server bauen und einrichten (von einem Rechner mit Ansible und Zugang zum CT):
   ```sh
   (cd server && npm ci && npm run build)
   cp ct/ansible/inventar.beispiel.yml ct/ansible/inventar.yml   # Adresse anpassen
   ansible-playbook -i ct/ansible/inventar.yml ct/ansible/playbook.yml
   ```
3. authentik: Provider/Application «Rosenweg Debug» (OIDC, vertraulich für das Web; die App nutzt den
   bestehenden öffentlichen Rosenweg-Client), Gruppen-Bindung `technik`.
4. Edge-Traefik: `debug.rosenweg4303.ch` → `http://<ipv4>:8080` (Tunnel `/geraet/tunnel` und Web),
   Website-Repo `edge-traefik/extra-routes.yml`.
5. DNS: Cloudflare CNAME `debug` → `kooperation` (proxied); UDM static-dns `debug` → Edge, `debug-adb` → CT
   (A **und** AAAA).
6. UDM-Firewall über die Network-API (siehe Tabelle oben).

**Firewall:** `ct/ansible/roles/rosenweg_debug/defaults/main.yml`. ADB-Ports aus allen Rosenweg-GBT-Netzen
ausser Guest, IPv4 und IPv6 (Entscheid Stefan 21.12.2026; Netze aus der UDM, Stand dort vermerkt). Das
Guest-Netz ist ausdrücklich gesperrt. Achtung: `192.168.2.0/24` ist auf der UDM das **Guest-Netz** (nicht
das Tunnelnetz von CT 113).
