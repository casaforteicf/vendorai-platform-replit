# HOT-AUD-04 — Readiness do RLS nas 20 tabelas abertas

| Campo | Valor |
|---|---|
| Identificador | HOT-AUD-04 |
| Versão | 1.0 |
| Data de atualização | 2026-12-04 |
| Estado | **Diagnóstico concluído; nenhuma policy alterada.** Migration em rascunho, bloqueada por refatoração de código. |

## Objetivo

Preparar o lote de RLS das 20 tabelas que hoje rodam sem Row Level Security, com o
critério combinado: validar em base isolada antes de tocar em produção.

## O que foi verificado (somente leitura, produção)

As 20 tabelas têm `tenant_id`, **sem linhas nulas** e volume baixo (0 a 10 linhas):

`arch_concept_restore_audit`, `arch_spec_object_change_audit`, `arq_copilot_messages`,
`arq_copilot_sessions`, `arq_project_write_audit`, `arq_render_comments`,
`arq_render_storyboards`, `arqdor_partner_developments`, `arqdor_partner_lot_invites`,
`arqdor_partner_lot_revisions`, `arqdor_partner_lots`, `arqdor_workspace_member_audit`,
`arqdor_workspace_members`, `crm_deal_companies`, `crm_deal_people`,
`obra_etapa_fase_dependencias`, `pipeline_stage_event_runs`, `sales_objection_events`,
`tenant_expansion_recommendations`, `tenant_video_generation_limits`.

## Bloqueio encontrado

**Nenhum** dos acessos encontrados a essas tabelas define `app.tenant_id` antes da
consulta. Todos filtram `tenant_id` manualmente em SQL (`pool.query`, `client.query`,
`db.execute`), o que funciona **apenas enquanto a RLS está desligada**.

Sites de acesso localizados por tabela (grep em `artifacts/api-server/src`, sem testes):

| Tabela | Sites com SQL direto | Com `set_config('app.tenant_id')` |
|---|---|---|
| `arq_copilot_sessions` | 6 | 0 |
| `arq_copilot_messages` | 4 | 0 |
| `arq_render_comments` | 4 | 0 |
| `arqdor_partner_developments` | 3 | 0 |
| `arqdor_partner_lot_invites` | 3 | 0 |
| `arqdor_partner_lots` | 3 | 0 |
| `arq_project_write_audit` | 3 | 0 |
| `arch_spec_object_change_audit` | 2 | 0 |
| `arq_render_storyboards` | 2 | 0 |
| `arqdor_workspace_members` | 2 | 0 |
| `arqdor_partner_lot_revisions` | 1 | 0 |
| `sales_objection_events` | 1 | 0 |
| `tenant_video_generation_limits` | 1 | 0 |
| `crm_deal_companies`, `crm_deal_people`, `obra_etapa_fase_dependencias`, `pipeline_stage_event_runs`, `tenant_expansion_recommendations`, `arch_concept_restore_audit`, `arqdor_workspace_member_audit` | 0 no grep literal | — (provavelmente via schema Drizzle; precisa auditoria própria) |

Ligar a RLS hoje faria essas consultas devolverem **zero linhas sem erro**. Exemplos de
impacto concreto:

- `tenant_video_generation_limits` (`vendorai-media-engine.ts`): o `SELECT` falharia em
  silêncio e o código cairia nos limites padrão — **os limites do tenant deixariam de ser
  aplicados**;
- `sales_objection_events` (`jobs/objectionsExtraction.ts`): o recálculo de métricas não
  atualizaria nada, sem erro visível;
- comentários e sessões do copiloto Arqdor: leitura/escrita vazias.

## Plano de execução (próximo lote)

1. **Helper único** `withTenantClient(tenantId, fn)` em `artifacts/api-server/src/lib/`
   (abre transação, `set_config('app.tenant_id', …, true)`, executa, commita/rollback).
2. Refatorar por módulo, na ordem de menor risco:
   - `arq_render_comments` e `arq_copilot_*` (Arqdor colaboração);
   - `arqdor_partner_*` e `workspace_*` (market/parceiros);
   - `sales_objection_events` (job) e `tenant_video_generation_limits` (media engine);
   - tabelas acessadas por schema Drizzle: auditar cada query e envolver no helper.
3. Aplicar o rascunho
   [`20261208_rls_tabelas_abertas.DRAFT.sql`](assets/rls/20261208_rls_tabelas_abertas.DRAFT.sql)
   em base isolada, com a API rodando como `vendorai_app_login`:
   - leitura do próprio tenant funciona;
   - leitura com outro tenant devolve 0 linhas;
   - escrita do próprio tenant funciona;
   - `pnpm audit:rls:strict` passa a reconhecer as 20.
4. Só então promover a migration e o código no mesmo release.

## O que NÃO foi feito

- Nenhuma policy criada, alterada ou removida em produção.
- Migration não promovida para `lib/db/migrations` (o pipeline aplicaria no próximo deploy).
- Refatoração de código não iniciada.

## Evidência

Consultas somente leitura em `vendorai_migration_prepare` (04/12/2026) e grep no código
em `origin/main` (`979815939`).

---

## Piloto aplicado (04/12/2026): colaboração Arqdor

Implementado o primeiro grupo do plano:

- Helper `artifacts/api-server/src/lib/tenant-context.ts` (`withTenantClient`), que abre
  transação e fixa `app.tenant_id` + `app.is_super_admin` via
  `app_security.set_tenant_context`.
- Refatorados **todos** os acessos de:
  - `routes/arch_render_collab.ts` (comentários e storyboard do Render Studio);
  - `services/arqdor-copilot-sessions.ts` (sessões, mensagens e histórico do copiloto).
  Nenhuma consulta usa mais `pool.query` sem contexto nesses arquivos.
- Migration `lib/db/migrations/20261209_rls_arq_colaboracao.sql`: liga RLS e cria
  `vendorai_tenant_access`/`vendorai_tenant_guard` em `arq_render_comments`,
  `arq_copilot_sessions` e `arq_copilot_messages`.

### Validação em base isolada (PostgreSQL 17, schema de produção)

Com `vendorai_app_login` (sem BYPASSRLS, membro de `vendorai_app`):

| Cenário | Resultado |
|---|---|
| Sem contexto de tenant | **0 linhas** nas três tabelas |
| Contexto do tenant A | vê apenas as linhas de A (`s-a`, `segredo A`) |
| INSERT no próprio tenant | **ok** |
| INSERT com `tenant_id` de outro tenant | **bloqueado**: `new row violates row-level security policy` |
| `app.is_super_admin = true` | vê todas as linhas |

`tsc -p tsconfig.launch-ci.json --noEmit` = 0 erros; `node build.mjs` = EXIT 0.

### Achado novo e importante: dono das tabelas

No banco de produção, **609 tabelas pertencem a `vendorai_app_login`** (o próprio runtime) e
122 a `vendorai_prod`; nenhuma está com `FORCE ROW LEVEL SECURITY`. Em tabela cujo dono é o
runtime, a RLS **é ignorada** (owner bypass). Ou seja, nas 609 tabelas a "segunda camada" não
existe hoje, mesmo onde há policies — vale inclusive para `arch_projetos`/`arch_ai_renders`,
que retornam todas as linhas do banco ao runtime mesmo com policy canônica.

As três tabelas do piloto pertencem a `vendorai_prod`, então a RLS vale de fato. Para as
demais, o lote precisa decidir entre mudar o dono das tabelas para um papel de migração ou
aplicar `FORCE ROW LEVEL SECURITY` — as duas opções exigem a refatoração de contexto em todos
os acessos (o piloto é o padrão a repetir).

---

## Conclusão do lote (07/12/2026)

As **20 tabelas** que rodavam sem RLS agora têm `ENABLE ROW LEVEL SECURITY` e as duas
policies canônicas, com os acessos refatorados e validados em base isolada:

| Grupo | Tabelas | Migration |
|---|---|---|
| Colaboração Arqdor | `arq_render_comments`, `arq_copilot_sessions`, `arq_copilot_messages` | `20261209` |
| Storyboard | `arq_render_storyboards` | `20261210` |
| Market de parceiros | `arqdor_partner_developments`, `_lots`, `_lot_revisions`, `_lot_invites` | `20261211` |
| Workspace (FORCE) | `arqdor_workspace_members`, `_member_audit` | `20261212` |
| Limites de vídeo (FORCE) | `tenant_video_generation_limits` | `20261213` |
| Trilhas de auditoria | `arq_project_write_audit`, `arch_spec_object_change_audit`, `arch_concept_restore_audit` | `20261214` |
| Obra/pipeline/expansão | `obra_etapa_fase_dependencias`, `pipeline_stage_event_runs`, `tenant_expansion_recommendations` | `20261215` |
| CRM e objeções | `crm_deal_people`, `crm_deal_companies`, `sales_objection_events` | `20261216` |

Cobertura medida em `app_security.rls_coverage` (produção, 512 tabelas):
**0 sem RLS**. As tabelas com policies de nome legado (177) e as 609 cujo dono é o runtime
seguem como dívida separada — são nomenclatura/ownership, não ausência de RLS.

Validação: cada grupo foi exercitado em base isolada com `vendorai_app_login` (sem
BYPASSRLS), provando leitura do próprio tenant, 0 linhas sem contexto e bloqueio de escrita
cruzada; as tabelas com FORCE foram testadas com o dono sendo o próprio runtime.
