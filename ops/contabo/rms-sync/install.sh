#!/bin/bash
# Run only from a reviewed checkout of this directory.
set -euo pipefail
cd "$(dirname "$0")"
[[ $EUID == 0 ]] || exit 64
mkdir -p /etc/vendorai /usr/local/libexec
copy_new(){
 if [[ -e $2 || -L $2 ]]; then
  [[ ! -L $2 ]] && cmp -s "$1" "$2" || { echo "Review existing $2"; exit 65; }
 else
  install -o root -g root -m 0644 "$1" "$2"
 fi
}
copy_new rms-sync.allow /etc/vendorai/rms-sync.allow
copy_new sync.sh /usr/local/libexec/vendorai-rms-sync
for unit in vendorai-rms-sync.{service,timer}; do copy_new "$unit" "/etc/systemd/system/$unit"; done
systemctl daemon-reload
systemctl start vendorai-rms-sync.service
systemctl enable --now vendorai-rms-sync.timer
