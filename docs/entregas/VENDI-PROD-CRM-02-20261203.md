# VENDI-PROD-CRM-02 — correções de produção do Vendi

- **Data:** 2026-12-03
- **Branch:** `feat/vendi-crm-hardening` (base `origin/main` `1425bb28b`)
- **Status:** validado tecnicamente e aplicado em produção (MCP + índice); merge em andamento.

## Correções

1. **`vendi_crm_summary` sem 401**: passou a usar a base de produção
   (`https://api.appvendorai.com/api`) em vez do override de homologação.
2. **Bundle do MCP reproduzível**: `/opt/vendi-mcp/index.js` foi reconstruído a partir de
   `artifacts/cloudflare-mcp/src/index.ts` com esbuild (ESM, packages externos), substituindo
   o patch manual. A tool `vendi_register_lot` (que existia só no bundle) foi portada para o
   repositório.
3. **Índice de leitura**: `activities_tenant_status_due_idx` em
   `activities(tenant_id, status, data_vencimento)`, no schema Drizzle e na migration
   `202612031300_activities_tenant_status_due_idx.sql`; aplicado em
   `vendorai_migration_prepare` (prod) e `vendorai_homolog`.
4. **Teste de contrato**: `vendi-crm-briefing.contract.test.ts` cobre auth interna,
   briefing read-only por tenant, listagem de tenants sem contagem cross-tenant (RLS),
   tools do MCP e existência do índice.

## Evidências

- `vitest run src/routes/vendi-crm-briefing.contract.test.ts` → **5/5**.
- `tsc -p tsconfig.launch-ci.json --noEmit` → **EXIT 0**.
- `node build.mjs` → **EXIT 0**.
- `pnpm --filter @workspace/cloudflare-mcp build` → **EXIT 0**.
- MCP em produção com **22 tools**; `vendi_crm_summary` KRAFT → 122; `vendi_crm_briefing`
  Vendor.ai → 298 leads / 331 atrasos; `vendi_tenants` → 11.
- Índice presente em prod e homolog (`pg_indexes`).

## Pendências

- O merge dispara rebuild da API; a migration é idempotente e o índice já foi aplicado.
- Deploy reprodutível do MCP ainda é manual (substituição do bundle + restart); não há
  pipeline próprio para o `vendi-mcp`.
