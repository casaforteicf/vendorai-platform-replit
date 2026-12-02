#!/usr/bin/env bash
# Gate técnico do lote CRM-PIPELINE-CONFIABILIDADE (Fase 3).
#
# Roda tudo que o deploy precisa garantir antes de publicar:
#   1. build da API (esbuild — gate real)
#   2. testes de contrato/matriz (vitest)
#   3. guardas do frontend (PATCH de etapa + catálogo sincronizado)
#   4. build do frontend (vite)
#   5. smoke opcional contra homologação/produção (SMOKE_EMAIL/SMOKE_PASSWORD)
#
# Uso: bash infra/deploy/gate.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

echo "== [1/5] build da API =="
(cd artifacts/api-server && node ./build.mjs)

echo "== [2/5] testes de contrato/matriz =="
(cd artifacts/api-server && npx vitest run \
  src/__tests__/pipeline-stages-catalog.test.ts \
  src/__tests__/deal-move-matrix.test.ts \
  src/__tests__/deal-error-contract.test.ts \
  src/__tests__/deal-stage-responsible.test.ts \
  src/__tests__/transfer-pipeline-optional-justification.test.ts)

echo "== [3/5] guardas do frontend =="
(cd artifacts/frontend && node ./scripts/audit-deal-contract.mjs && node ./scripts/pipeline-stages.mjs --check)

echo "== [4/5] build do frontend =="
(cd artifacts/frontend && npx vite build --config vite.config.ts)

echo "== [5/5] smoke (opcional) =="
if [ -n "${SMOKE_EMAIL:-}" ] && [ -n "${SMOKE_PASSWORD:-}" ]; then
  node scripts/smoke-crm.mjs
else
  echo "pulado: defina SMOKE_EMAIL/SMOKE_PASSWORD para validar a release em execução."
fi

echo "✓ gate CRM concluído"
