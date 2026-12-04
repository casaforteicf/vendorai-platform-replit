#!/usr/bin/env bash
set -euo pipefail

SRC=/opt/vendorai/deploy-src
APPROOT=/var/www/vendorai-app
RELDIR=$APPROOT/releases

echo "=== DISCO ANTES ==="; df -h / | tail -1

# pre-limpeza segura: remove imagem homolog antiga SE nao estiver em uso (rmi recusa se em uso)
docker rmi vendorai-api:homolog 2>/dev/null && echo "imagem homolog antiga removida" || echo "imagem homolog mantida (em uso ou ausente)"

cd "$SRC"
REL=$(git rev-parse HEAD)
echo "=== COMMIT A PUBLICAR: $REL ==="
git --no-pager log --oneline -1

echo "=== PNPM INSTALL (monorepo) ==="
pnpm install --no-frozen-lockfile

echo "=== BUILD FRONTEND (vite, sem postbuild) ==="
cd "$SRC/artifacts/frontend"
VITE_MULTI08_PROJECT_ACL=true pnpm exec vite build --config vite.config.ts

DIST="$SRC/artifacts/frontend/dist/public"
if [ ! -f "$DIST/index.html" ]; then
  echo "ERRO: build nao gerou index.html em $DIST — ABORTANDO, nada foi trocado."
  exit 1
fi

TARGET="$RELDIR/$REL"
echo "=== PUBLICANDO EM $TARGET ==="
rm -rf "$TARGET"
mkdir -p "$TARGET"
cp -r "$DIST"/. "$TARGET"/
chown -R www-data:www-data "$TARGET"

PREV=$(readlink -f "$APPROOT/current" 2>/dev/null || echo none)
echo "RELEASE ANTERIOR (rollback): $PREV"

ln -sfn "$TARGET" "$APPROOT/current"
echo "=== LINK TROCADO -> $(readlink -f "$APPROOT/current") ==="

echo "=== VALIDACAO ==="
test -f "$APPROOT/current/index.html" && echo "index.html OK" || echo "index.html FALTANDO"
ls "$APPROOT/current/assets" 2>/dev/null | sed -n '1,3p'

# Retencao: mantem os 10 releases mais recentes + o atual (o release anterior
# continua disponivel para rollback). Sem isso o diretorio crescia ~48MB por
# deploy e encheu o disco (270 releases = 13GB, 2026-12-04).
bash /opt/vendorai/prune-releases.sh >> /opt/vendorai/logs/prune-releases.log 2>&1 || true

echo "=== DISCO DEPOIS ==="; df -h / | tail -1
echo "ROLLBACK se precisar: ln -sfn $PREV $APPROOT/current"
echo "=== CONCLUIDO ==="
