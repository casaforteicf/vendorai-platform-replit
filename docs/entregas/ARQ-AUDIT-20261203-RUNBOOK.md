# Runbook — ativação e verificação do lote ARQ-AUDIT-20261203

Complemento operacional do registro [ARQ-AUDIT-20261203.md](./ARQ-AUDIT-20261203.md).
Nenhum comando abaixo deve ser executado em produção sem promoção aprovada.

## 1. Pré-requisitos

- Branch `feat/arqdor-audit-p0-p3-20261203` revisada e mergeada conforme o processo de releases.
- `APP_DATABASE_URL` apontando para o banco do ambiente (produção: `vendorai-prod-db`,
  base `vendorai_migration_prepare`; **não** é o Supabase).
- Token de usuário `tenant_admin` do tenant alvo para os endpoints autenticados.

## 2. Migrations

Ordem: `202612031310` (fila/custos/dimensões), `202612031400` (copiloto),
`202612031500` (storyboard/comentários), `202612031600` (auditoria de escrita).

```bash
# no host, com o código do release
pnpm --filter @workspace/db run migrate:status
pnpm --filter @workspace/db run migrate
```

Verificação somente leitura:

```sql
SELECT column_name FROM information_schema.columns
 WHERE table_name = 'arch_ai_renders'
   AND column_name IN ('requested_resolution','native_width','final_width','upscaled','error_code');

SELECT to_regclass('public.arq_copilot_sessions'),
       to_regclass('public.arq_copilot_messages'),
       to_regclass('public.arq_render_storyboards'),
       to_regclass('public.arq_render_comments');
```

Todas as colunas/tabelas devem existir. Sem isso, o worker grava apenas o essencial e
copilot/storyboard degradam para o comportamento local.

## 2.1 Diagnóstico único (somente leitura)

`GET /api/arch/audit-diagnostics` (super_admin) devolve: commit/release, host/banco do
runtime (sem credenciais), presença das migrations `202612031310/1400/1500`, contagens
de projetos/orçamento/drafts, fila por status e por `error_code`, e se R2/Supabase estão
configurados. Usar antes e depois da promoção e anexar a saída.

## 2.2 Smoke test read-only

```bash
ARQ_BASE_URL=https://app.appvendorai.com ARQ_TOKEN=<jwt> \
  pnpm --filter @workspace/api-server smoke:arqdor
```

Valida `healthz`, `ai-health`, `audit-diagnostics`, conciliação de orçamento e
candidatos a expiração — somente GETs, sem custo nem mutação. Exit 0 = tudo ok.

## 3. Fila de render

1. `GET /api/arch/ai-health` com token do tenant.
2. Conferir `render_queue.by_status` e `render_queue.recent_failures`.
3. Um job novo deve sair de `queued` → `processando` → `concluido`.
4. Reiniciar a API durante um job e confirmar que ele é retomado após o lease
   (10 min) ou antes, se o worker reiniciar.
5. `upscaled=true` é esperado quando o provedor entrega menos que a resolução pedida;
   `output_width/height` devem bater com o arquivo final.
6. Teto de custo: definir `ARQDOR_RENDER_DAILY_BUDGET_USD` para limitar o gasto diário
   por tenant; ao atingir, o job falha com `render_budget_exceeded` sem chamar o provedor.

## 4. ACL por projeto (ARQ-009)

```bash
# 1) cobertura (dry-run)
curl -sS -H "Authorization: Bearer $TOKEN" \
  https://app.appvendorai.com/api/arqdor/projects/membership-coverage

# 2) simular backfill (sem confirm)
#    userId é opcional quando existe exatamente um tenant_admin ativo
curl -sS -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"userId":"<uuid-do-owner>"}' \
  https://app.appvendorai.com/api/arqdor/projects/membership-backfill

# 3) aplicar de fato (revisar a lista do passo 2 antes)
curl -sS -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"userId":"<uuid-do-owner>","confirm":true}' \
  https://app.appvendorai.com/api/arqdor/projects/membership-backfill
```

Checklist antes de ligar `ARQDOR_PROJECT_ACL_ENABLED=true`:

- [ ] `projectsWithoutMembers = 0` no ambiente alvo.
- [ ] Cada projeto tem ao menos um `owner`.
- [ ] Teste negativo: usuário do tenant B recebe 403/404 em projeto do tenant A.
- [ ] Teste de papel: `viewer` não grava; `editor` grava; `owner` administra.
- [ ] Rollback documentado: desligar a flag restaura o comportamento tenant-wide.

## 5. Orçamento canônico

```bash
# relatório de conciliação (por projeto)
GET /api/arch/orcamento/legacy-reconciliation

# migrar um projeto
POST /api/arch/orcamento/migrate-legacy  {"projectId":"<uuid>"}

# migrar todos os projetos do tenant (limite 200)
POST /api/arch/orcamento/migrate-legacy  {}
```

Critério de aceite: após a migração, `legacy_items == budget_items` e
`legacy_total == grand_total` para cada projeto no relatório. Reexecutar é seguro
(marcador em `arch_budgets.notes` impede duplicação).

## 6. Copilot e Render Studio

- Copilot: abrir o painel, conversar, recarregar a página e confirmar que o histórico
  volta; trocar de projeto e voltar.
- Storyboard: adicionar duas versões, reordenar, recarregar e confirmar a ordem.
- Comentários: comentar, recarregar e confirmar autor/data; validar que outro usuário
  do tenant vê o comentário e que só autor/admin remove.

## 6.1 Retenção de rascunhos (ARQ-014)

- Padrão: apenas mede (`ARQDOR_DRAFT_ARCHIVE_ENABLED` ausente/false).
- Para ativar: definir `ARQDOR_DRAFT_TTL_DAYS` (mín. 30, padrão 180) e
  `ARQDOR_DRAFT_ARCHIVE_ENABLED=true`; o job roda diariamente às 04:30.
- Antes de ligar, conferir `GET /arch/concept-projects/archive-candidates?days=<TTL>`
  e o log `arqdor/draft-retention: medição`.
- Arquivamento é reversível (status `archived`), não apaga nada e ignora projetos já
  enviados ao profissional.

## 7. Rollback

| Mudança | Rollback |
|---|---|
| ACL | `ARQDOR_PROJECT_ACL_ENABLED=false` (ou remover a variável) |
| Fila/copilot/storyboard | reverter o release; tabelas/colunas novas são aditivas e podem ficar |
| Orçamento migrado | orçamentos criados têm `notes` com `[migração legado 2026-12]`; remover somente após aprovação |
| Frontend | symlink `/var/www/vendorai-app/current` para o release anterior |

## 8. Evidências a anexar na promoção

- Saída de `migrate:status`.
- `membership-coverage` antes/depois.
- `legacy-reconciliation` antes/depois.
- `ai-health` com fila zerada/erros classificados.
- Build/tsc/testes do commit promovido.
