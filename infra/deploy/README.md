# Gate de deploy (CRM-PIPELINE-CONFIABILIDADE — Fase 3)

O deploy automático da Contabo (`/opt/vendorai/deploy-backend.sh` e
`deploy-frontend-auto.sh`) hoje valida **build** (tsc/esbuild/vite) e **healthcheck**. Ele não roda
testes nem smoke — foi assim que os incidentes `INVALID_TENANT_STAGE` (#3927) e "lead não entra na
pipeline" (#3932) chegaram em produção.

## O que rodar

```bash
bash infra/deploy/gate.sh
```

1. `node build.mjs` da API (gate real do bundle);
2. `vitest` dos testes de contrato/matriz do CRM;
3. guardas do frontend (`audit-deal-contract`, `pipeline-stages --check`);
4. `vite build` do frontend;
5. smoke opcional (não destrutivo) contra homologação/produção:
   `SMOKE_EMAIL=... SMOKE_PASSWORD=... SMOKE_BASE_URL=http://127.0.0.1:5000 node scripts/smoke-crm.mjs`.

## Como plugar na VPS (quando houver acesso)

No `/opt/vendorai/deploy-backend.sh`, antes do build da imagem:

```bash
bash /caminho/do/checkout/infra/deploy/gate.sh || { echo "gate CRM falhou"; exit 1; }
```

E depois do healthcheck de homologação (`:5000`), antes de promover para produção:

```bash
SMOKE_BASE_URL=http://127.0.0.1:5000 SMOKE_EMAIL="$SMOKE_EMAIL" SMOKE_PASSWORD="$SMOKE_PASSWORD" \
  node /caminho/do/checkout/scripts/smoke-crm.mjs
```

Se o smoke falhar, o script deve abortar antes de trocar o `current` do frontend e antes de subir a
imagem em produção — mantendo o release anterior.

## Correção pendente do `tsc` (duas instâncias de `drizzle-orm`)

O `tsc -p tsconfig.launch-ci.json` falha com ~659 erros porque o lockfile resolvia **duas**
variantes de `drizzle-orm` (`pg@8.20.0` e `pg@8.23.1`). O lote adiciona `pnpm.overrides.pg = 8.23.1`
e regenera o `pnpm-lock.yaml` (agora com uma única variante). A validação final do `tsc` acontece no
próximo `pnpm install` do deploy — a sessão que fez a mudança não reinstalou dependências para não
interferir em outros agentes que compartilham o mesmo `node_modules`.

## Regra de PR

Toda correção que toca etapa de negócio precisa de:

- caso na **matriz de transição** (`src/__tests__/deal-move-matrix.test.ts`) ou no **contrato de
  erros** (`deal-error-contract.test.ts`);
- nenhuma transição decidida no cliente (o `audit-deal-contract` bloqueia `PATCH` de etapa).
