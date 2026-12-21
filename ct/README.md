# CT «rosenweg-debug» (Rosenweg-pve2)

Noch **nicht** eingerichtet – zuerst Freigabe durch Stefan (Etappe 4, [../docs/architektur.md](../docs/architektur.md)).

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
4. Edge-Traefik: `debug.rosenweg4303.ch` → `http://<ipv4>:8080` (Tunnel `/geraet/tunnel` und Web).
5. Interner DNS: `debug.rosenweg4303.ch` A **und** AAAA (UDM static-dns).

**Firewall:** `ct/ansible/roles/rosenweg_debug/defaults/main.yml`. ADB-Ports aus allen Rosenweg-GBT-Netzen
ausser Guest, IPv4 und IPv6 (Entscheid Stefan 21.12.2026; Netze aus der UDM, Stand dort vermerkt). Das
Guest-Netz ist ausdrücklich gesperrt. Achtung: `192.168.2.0/24` ist auf der UDM das **Guest-Netz** (nicht
das Tunnelnetz von CT 113).
