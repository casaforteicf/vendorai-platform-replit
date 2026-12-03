# CRM-ATRASOS-PERGUNTAS — fila de atrasos e reconciliação de perguntas por etapa

**Identificador:** CRM-ATRASOS-PERGUNTAS · **Versão:** 1.0 · **Data:** 03/12/2026 (Europe/Berlin)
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

## Situação

**Implementado e validado tecnicamente; não homologado, não integrado e não publicado** até este registro.

Pendências:
1. Homologar a fila e a reconciliação em `homolog.appvendorai.com`.
2. Aprovação para merge e produção.
3. Teste de dados da reconciliação em tenant de homologação (perguntas antigas devem desaparecer da etapa atual e permanecer no histórico como `descartada`).
