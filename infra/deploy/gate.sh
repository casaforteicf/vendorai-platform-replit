#!/usr/bin/env bash
# Gate técnico do lote CRM-PIPELINE-CONFIABILIDADE (Fase 3).
#
# Modos:
#   GATE_MODE=full     (padrão) API + testes + guardas + frontend + smoke opcional
#   GATE_MODE=api      API + testes + guardas (usado pelo deploy-backend)
#   GATE_MODE=frontend guardas + build do frontend (usado pelo deploy-frontend)
#
# Uso: GATE_MODE=api bash infra/deploy/gate.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
MODE="${GATE_MODE:-full}"

run_api_tests() {
  (cd artifacts/api-server && npx vitest run \
    src/__tests__/pipeline-stages-catalog.test.ts \
    src/__tests__/deal-move-matrix.test.ts \
    src/__tests__/deal-error-contract.test.ts \
    src/__tests__/deal-stage-responsible.test.ts \
    src/__tests__/transfer-pipeline-optional-justification.test.ts)
}

run_guards() {
  (cd artifacts/frontend && node ./scripts/audit-deal-contract.mjs && node ./scripts/pipeline-stages.mjs --check)
}

case "$MODE" in
  api)
    echo "== [1/3] build da API =="
    (cd artifacts/api-server && node ./build.mjs)
    echo "== [2/3] testes de contrato/matriz =="
    run_api_tests
    echo "== [3/3] guardas do frontend =="
    run_guards
    ;;
  frontend)
    echo "== [1/2] guardas do frontend =="
    run_guards
    echo "== [2/2] build do frontend =="
    (cd artifacts/frontend && npx vite build --config vite.config.ts)
    ;;
  *)
    echo "== [1/5] build da API =="
    (cd artifacts/api-server && node ./build.mjs)
    echo "== [2/5] testes de contrato/matriz =="
    run_api_tests
    echo "== [3/5] guardas do frontend =="
    run_guards
    echo "== [4/5] build do frontend =="
    (cd artifacts/frontend && npx vite build --config vite.config.ts)
    echo "== [5/5] smoke (opcional) =="
    if [ -n "${SMOKE_EMAIL:-}" ] && [ -n "${SMOKE_PASSWORD:-}" ]; then
      node scripts/smoke-crm.mjs
    else
      echo "pulado: defina SMOKE_EMAIL/SMOKE_PASSWORD para validar a release em execução."
    fi
    ;;
esac

echo "✓ gate CRM ($MODE) concluído"
