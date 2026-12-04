#!/usr/bin/env bash
# Vendor.ai disk guard - via cron. So age quando disco >= LIMIAR%.
# Limpeza SEGURA apenas: imagens orfas + cache de build + logs + caches de pacote.
# NUNCA toca em: imagens com tag/em uso, containers, volumes, checkouts, dados.
set -uo pipefail
LIMIAR=85
STATE=/opt/vendorai/deploy-state
LOG=/opt/vendorai/logs/disk-guard.log
mkdir -p "$STATE" "$(dirname "$LOG")"
TS="$(date '+%Y-%m-%d %H:%M:%S')"
USO=$(df --output=pcent / | tail -1 | tr -dc '0-9')
echo "[$TS] uso=${USO}% limiar=${LIMIAR}%" >> "$LOG"
echo "ultimo_check=$TS uso=${USO}%" > "$STATE/disk-status"
if [ "${USO:-0}" -lt "$LIMIAR" ]; then exit 0; fi
# Nunca limpar durante um deploy: remover snapshots/camadas em uso ja corrompeu
# a exportacao de imagem (incidente ALINHA-01, 2026-11-26). Antes usavamos
# `fuser` e simplesmente pulavamos a limpeza: com deploy a cada 2-3 min e build
# de ~5 min o guard NUNCA limpava e o disco chegou a 97% (2026-12-04).
# Agora esperamos o lock ser liberado (ate 15 min) e limpamos em seguida.
exec 9>/opt/vendorai/deploy.lock
if ! flock -w 900 9; then
  echo "[$TS] deploy ocupado ha 15 min; limpeza adiada" >> "$LOG"
  exit 0
fi
echo "[$TS] >>> ACIONADO uso ${USO}% >= ${LIMIAR}%. Limpeza segura iniciada." >> "$LOG"
ANTES=$(df -h / | tail -1 | awk '{print $3" usado "$4" livre "$5}')
docker image prune -f >> "$LOG" 2>&1 || true
docker builder prune -f >> "$LOG" 2>&1 || true
bash /opt/vendorai/prune-releases.sh >> "$LOG" 2>&1 || true
apt-get clean >> "$LOG" 2>&1 || true
journalctl --vacuum-size=200M >> "$LOG" 2>&1 || true
find /var/log -type f -name '*.gz' -delete 2>/dev/null || true
find /var/log -type f -name '*.1' -delete 2>/dev/null || true
rm -rf /root/.npm/_cacache /root/.npm/_npx /root/.cache/ms-playwright /root/.cache/pnpm 2>/dev/null || true
DEPOIS=$(df -h / | tail -1 | awk '{print $3" usado "$4" livre "$5}')
USO2=$(df --output=pcent / | tail -1 | tr -dc '0-9')
echo "[$TS] <<< concluida. antes: $ANTES | depois: $DEPOIS" >> "$LOG"
echo "ultimo_acionamento=$TS antes=[$ANTES] depois=[$DEPOIS] uso_final=${USO2}%" > "$STATE/disk-alert"
if [ "${USO2:-0}" -ge "$LIMIAR" ]; then
  echo "[$TS] ATENCAO ainda ${USO2}% apos limpeza segura - acao manual necessaria (checkouts/imagens)" >> "$LOG"
  echo "ATENCAO $TS ainda ${USO2}% apos limpeza - acao manual necessaria" > "$STATE/disk-alert-critico"
fi
exit 0
