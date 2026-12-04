#!/usr/bin/env bash
# Auto-deploy do FRONTEND: detecta commit novo na main e publica.
# Build-abort-safe: se o build/publish falhar, o release anterior e MANTIDO.
# Usa o MESMO lock do backend (deploy.lock) pra serializar o uso do deploy-src.
set -uo pipefail
BASE=/opt/vendorai
SRC="$BASE/deploy-src"
STATE="$BASE/deploy-state"
TS="$(date +%Y%m%d-%H%M%S)"
LOG="$BASE/logs/deploy-frontend-$TS.log"
mkdir -p "$STATE" "$BASE/logs"
exec 9>"$BASE/deploy.lock"
if ! flock -n 9; then echo "[$TS] outro deploy em andamento; saindo" >>"$LOG"; exit 0; fi
cd "$SRC" || { echo "[$TS] sem deploy-src" >>"$LOG"; exit 1; }
git fetch origin main --quiet 2>>"$LOG" || { echo "[$TS] fetch falhou" >>"$LOG"; exit 1; }
REMOTE="$(git rev-parse origin/main)"
LAST="$(cat "$STATE/last-frontend-sha" 2>/dev/null || echo none)"
if [ "$REMOTE" = "$LAST" ] && [ "${FORCE:-0}" != "1" ]; then exit 0; fi
echo "[$TS] frontend: publicando $REMOTE (anterior: $LAST)" >>"$LOG"
git reset --hard origin/main --quiet 2>>"$LOG"
if bash "$BASE/deploy-frontend.sh" >>"$LOG" 2>&1; then
  echo "$REMOTE" > "$STATE/last-frontend-sha"
  echo "OK $TS frontend=$REMOTE" > "$STATE/last-frontend-status"
  echo "[$TS] frontend OK -> $REMOTE" >>"$LOG"
else
  echo "FAIL $TS build/publish do frontend falhou; release anterior mantido" > "$STATE/last-frontend-status"
  echo "[$TS] frontend FALHOU (release anterior mantido)" >>"$LOG"
fi
