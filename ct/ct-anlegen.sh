#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# ct/ct-anlegen.sh – CT «rosenweg-debug» auf Rosenweg-pve2 anlegen (Debian 13, unprivilegiert, Ceph, HA).
#
#   ct/ct-anlegen.sh <ct-nr> <ipv4> <ipv6> [--wirklich]
#   ct/ct-anlegen.sh 153 100.64.2.72 2a02:16a:1400:9::72
#
# Ohne --wirklich zeigt das Skript nur, was es tun wuerde. Laeuft auf pve2 (als stefan.mueller mit sudo).
# CT-Nummer und Adressen VORHER pruefen: pvesh get /cluster/resources --type vm, ping, docs/infrastruktur.md
# der Website. Gateway und DNS kommen aus CT 128 (wie bei den anderen Rosenweg-Diensten). IPv6 wird nie
# abgeschaltet. Danach: ansible-playbook -i <inventar> ct/ansible/playbook.yml
set -eu
[ $# -ge 3 ] || { sed -n '4,6p' "$0"; exit 2; }
CT=$1; IP4=$2; IP6=$3; WIRKLICH=${4:-}
VORLAGE_CT=128

tu() {
  echo "+ $*"
  if [ "$WIRKLICH" = "--wirklich" ]; then sudo "$@"; fi
}

if sudo pct status "$CT" >/dev/null 2>&1; then
  echo "CT $CT gibt es schon – Abbruch." >&2; exit 1
fi
NETZ=$(sudo pct config $VORLAGE_CT | sed -n 's/^net0: //p')
GW4=$(printf '%s' "$NETZ" | tr ',' '\n' | sed -n 's/^gw=//p')
GW6=$(printf '%s' "$NETZ" | tr ',' '\n' | sed -n 's/^gw6=//p')
BRUECKE=$(printf '%s' "$NETZ" | tr ',' '\n' | sed -n 's/^bridge=//p')
DNS=$(sudo pct config $VORLAGE_CT | sed -n 's/^nameserver: //p')
VORLAGE=$(sudo pveam list local | awk '/debian-13-standard_.*_amd64/ {print $1}' | sort | tail -1)
[ -n "$VORLAGE" ] || { echo "Keine Debian-13-Vorlage: sudo pveam update && sudo pveam download local debian-13-standard_…" >&2; exit 1; }

NET0="name=eth0,bridge=${BRUECKE:-vmbr2},ip=$IP4/24,gw=$GW4,ip6=$IP6/64"
[ -n "$GW6" ] && NET0="$NET0,gw6=$GW6"

tu pct create "$CT" "$VORLAGE" \
  --hostname rosenweg-debug --unprivileged 1 --features nesting=1 \
  --cores 2 --memory 1024 --swap 512 --rootfs lxcs:8 \
  --net0 "$NET0" --nameserver "$DNS" --onboot 1 \
  --description "Rosenweg Debug: ADB-Freigabe der Android-Geraete (github.com/Rosenweg/rosenweg-debug)"
tu pct start "$CT"
tu ha-manager add "ct:$CT" --state started
echo "Fertig. Weiter mit ct/ansible (siehe ct/README.md)."
