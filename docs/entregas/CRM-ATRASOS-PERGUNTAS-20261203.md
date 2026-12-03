# CRM-ATRASOS-PERGUNTAS — fila de atrasos e reconciliação de perguntas por etapa

**Identificador:** CRM-ATRASOS-PERGUNTAS · **Versão:** 1.2 · **Data:** 03/12/2026 (Europe/Berlin)
**Origem:** auditoria CRM/pipelines/fluxos — CasaForteICF (02/12/2026): CRM-001 (atividades vencidas) e CRM-007 (perguntas de etapa antigas).
**Branch:** `feat/crm-atrasos-perguntas-20261203` · **Base:** `origin/main` @ `c90cd919a`

## Objetivo e escopo autorizado

1. Dar ao CRM uma fila priorizada de **atividades vencidas**, com tempo de atraso, responsável, origem, lead e acesso à Central do Lead para conclusão/reagendamento auditável.
2. **Arquivar perguntas dinâmicas pendentes de etapas anteriores** quando o negócio muda de etapa ou de pipeline, preservando o histórico (status `descartada`), sem apagar registros.

Fora do escopo: alterar a política de escalonamento das atividades, editar o Banco (migration) ou permitir conclusão em massa pela própria fila. A fila é somente leitura; a ação continua na Central do Lead, onde o resultado obrigatório e o histórico já existem.

## Implementado

### Fila de atividades vencidas
- `artifacts/frontend/src/lib/overdueActivities.ts`: cálculo de dias de atraso, faixas (até 30, 31–90, acima de 90) e resumo (total, sem responsável, faixas). Ignora status diferente de `pendente` e vencimento futuro/inválido.
- `artifacts/frontend/src/pages/OverdueActivities.tsx`: página `/atividades/atrasadas` com KPIs, busca, filtro por responsável e faixa, ordenação do mais antigo para o mais recente, badges de “Lead arquivado/indisponível” e “Sem responsável”, origem/etapa de origem e botão para abrir o lead ou o negócio.
- `artifacts/frontend/src/AppLegacy.tsx`: rota protegida `/atividades/atrasadas`.
- `artifacts/frontend/src/pages/WorkCenterHome.tsx`: botão “Fila completa de atrasos” no topo da Central de Trabalho.
- Erros de leitura usam `ApiFailure`/`DataLoadError` com HTTP, endpoint, `x-request-id` e retry — mesmo padrão do lote CRM-P1-ERROS.

### Reconciliação de perguntas por etapa
- `artifacts/api-server/src/services/stage-question-reconciliation.ts`: arquiva (`status = descartada`) apenas perguntas **pendentes** do mesmo tenant/lead/deal cuja `stageKey` difere da etapa atual. Idempotente e sem delete.
- `artifacts/api-server/src/routes/deals.ts`: chamada após mudança de etapa no PATCH do negócio, na devolução “falta informação” para Qualificado e na transferência para pipeline comercial/aquecimento/parceiros. Falha na reconciliação é registrada em log e não bloqueia a mudança de etapa.
- Execução/suporte não alteram a etapa comercial do negócio, então não disparam a reconciliação.

## Validação executada

| Check | Resultado |
|---|---|
| `vitest` helpers de atraso (`overdueActivities.test.ts`) | **PASS** — 5 testes |
| `vitest` página da fila (`OverdueActivities.test.tsx`) | **PASS** — 2 testes (lista + erro/retry) |
| `vitest` reconciliação (`stage-question-reconciliation.test.ts`) | **PASS** — 3 testes |
| Gate oficial API (`GATE_MODE=api bash infra/deploy/gate.sh`) | **EXIT 0** — build + 35 testes de contrato/matriz + guardas |
| Gate oficial frontend (`GATE_MODE=frontend bash infra/deploy/gate.sh`) | **EXIT 0** — guardas + `vite build` |
| Typecheck frontend | 286 erros pré-existentes da main; nenhum nos arquivos novos/alterados |
| Typecheck API local | 659 erros pré-existentes por tipos duplicados de `drizzle/pg` no worktree; nenhum nos arquivos alterados. O gate `tsc` do `Dockerfile.deploy` roda em container limpo no deploy. |

## Homologação — 03/12/2026

**Frontend:** `https://homolog.appvendorai.com/atividades/atrasadas`, release `/var/www/vendorai-app/releases/crm-hml-85a3f86ed`.
**Backend:** `vendorai-homolog-api` na imagem `vendorai-api:crm-hml-1180175e1` (contém a reconciliação); produção permaneceu na `main` (`vendorai-api:main-3d4532f3d`).

Teste no navegador (Chromium/browserless) com `/activities/overdue`, `/leads` e `/users` interceptados — sem escrita:

- 2 atividades: 120 dias (com responsável) e 45 dias (sem responsável, lead fora da lista ativa).
- A página mostra total 2, acima de 90 dias 1, 31–90 dias 1, sem responsável 1; badges “120 dias de atraso”, “45 dias de atraso”, “Sem responsável” e “Lead arquivado/indisponível”; botões “Abrir lead”/“Abrir negócio”; nenhum `pageerror`.
- Com `/activities/overdue` em 500: painel de erro com `HTTP 500`, endpoint e `código HML-OVERDUE-500` + “Tentar novamente”, sem linhas enganosas.
- Durante o carregamento os KPIs mostram `—` (não zero).

**Evidência visual:** [fila de atrasos](assets/crm-atrasos-20261203/fila-atrasos-homolog.png) e [estado de erro](assets/crm-atrasos-20261203/fila-atrasos-erro-homolog.png).

**Rollback da homologação:**

```bash
docker rm -f vendorai-homolog-api && docker rename vendorai-homolog-api-prev-20261203-154352 vendorai-homolog-api && docker start vendorai-homolog-api
```

## Publicação em produção — 03/12/2026

**Merge:** PR #3998 squash em `e3b8d7d19` na `main`; auto-deploy publicou homologação e produção.

| Item | Valor |
|---|---|
| Commit integrado | `e3b8d7d19` (`feat(crm): fila de atividades vencidas e reconciliação de perguntas por etapa`) |
| Backend em produção | `vendorai-prod-api-final` na imagem `vendorai-api:main-e3b8d7d19`; healthcheck 200 |
| Frontend em produção | `/var/www/vendorai-app/current` → release `e3b8d7d196ec1fe1ef6f573c5d9a3d890465dbd2` |
| Rota nova | `/atividades/atrasadas` presente no bundle |
| Cabeçalho | `x-request-id` em `/api/auth/healthz` (200) e em rota sem token (401) |

**Verificação em produção** (`https://app.appvendorai.com/atividades/atrasadas`, Chromium/browserless, APIs de leitura interceptadas — sem escrita):

- Fila com 2 itens: 120 dias (responsável Ana) e 45 dias (sem responsável, lead fora da lista ativa); KPIs 2/1/1/1; badges de atraso, “Sem responsável” e “Lead arquivado/indisponível”; nenhum `pageerror`.
- `/activities/overdue` em 500: painel com `HTTP 500`, endpoint e `código HML-OVERDUE-500` + retry; nenhuma linha enganosa.

**Evidência visual:** [fila em produção](assets/crm-atrasos-20261203/fila-atrasos-producao.png) e [erro em produção](assets/crm-atrasos-20261203/fila-atrasos-erro-producao.png).

**Rollback:**

```bash
# backend para a versão anterior ao merge
DEPLOY_IMAGE=vendorai-api:main-41d5bb423 bash /opt/vendorai/deploy-backend.sh
# frontend para o release anterior disponível
ln -sfn /var/www/vendorai-app/releases/41c62591c9fc930916e96a3dee1c534702305d78 /var/www/vendorai-app/current
```

## Situação

**Publicado e verificado em produção** (`e3b8d7d19`), com homologação prévia e rollback documentado.

Pendências:
1. Teste de dados da reconciliação em tenant de homologação (perguntas antigas devem desaparecer da etapa atual e permanecer no histórico como `descartada`). A lógica está publicada, mas a prova com dados reais ainda não foi feita.
2. Política de escalonamento das atividades vencidas (quem recebe, em quanto tempo) permanece uma decisão de negócio.
