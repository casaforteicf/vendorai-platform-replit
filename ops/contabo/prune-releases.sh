#!/usr/bin/env bash
# Retencao de releases do frontend.
# Mantem os N releases mais recentes (default 10) + o release apontado por
# /var/www/vendorai-app/current. NUNCA toca em dados, containers ou no release atual.
# Antes deste script: 270 releases x 48MB = 13GB (disco chegou a 97%).
#
# Uso:
#   bash /opt/vendorai/prune-releases.sh            # aplica
#   DRY_RUN=1 bash /opt/vendorai/prune-releases.sh  # so lista o que sairia
#   KEEP_RELEASES=20 bash /opt/vendorai/prune-releases.sh
set -uo pipefail

APPROOT=/var/www/vendorai-app
RELDIR="$APPROOT/releases"
KEEP="${KEEP_RELEASES:-10}"
LOG=/opt/vendorai/logs/prune-releases.log
TS="$(date '+%Y-%m-%d %H:%M:%S')"
mkdir -p "$(dirname "$LOG")" 2>/dev/null || true

[ -d "$RELDIR" ] || { echo "[$TS] sem $RELDIR; nada a fazer" >>"$LOG"; exit 0; }

CURRENT="$(readlink -f "$APPROOT/current" 2>/dev/null || true)"
TOTAL=0
KEPT=0
REMOVED=0

# Ordem: mais recente primeiro (mtime), apenas diretorios dentro de $RELDIR.
while IFS= read -r entry; do
  [ -n "$entry" ] || continue
  dir="${entry%/}"
  TOTAL=$((TOTAL + 1))

  # Blindagem: so mexe em caminho direto dentro do RELDIR.
  case "$dir" in
    "$RELDIR"/*) ;;
    *) echo "[$TS] ignorado (fora do RELDIR): $dir" >>"$LOG"; continue ;;
  esac
  [ -d "$dir" ] || continue

  if [ -n "$CURRENT" ] && [ "$(readlink -f "$dir")" = "$CURRENT" ]; then
    KEPT=$((KEPT + 1)); continue
  fi
  if [ "$KEPT" -lt "$KEEP" ]; then
    KEPT=$((KEPT + 1)); continue
  fi

  if [ "${DRY_RUN:-0}" = "1" ]; then
    echo "[$TS] DRY_RUN removeria $dir ($(du -sh "$dir" 2>/dev/null | awk '{print $1}'))" >>"$LOG"
  else
    rm -rf -- "$dir" && REMOVED=$((REMOVED + 1))
  fi
done < <(ls -1dt "$RELDIR"/*/ 2>/dev/null)

LIVRE="$(df -h / | tail -1 | awk '{print $4}')"
echo "[$TS] retencao releases: total=$TOTAL mantidos=$KEPT removidos=$REMOVED keep=$KEEP livre=$LIVRE" >>"$LOG"
exit 0
