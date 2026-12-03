# Plano — Confiabilidade da Pipeline CRM (2026-12-02)

Lote: **CRM-PIPELINE-CONFIABILIDADE** · Status: **concluído e publicado** — Fases 0 a 4 mergeadas na `main`; Fases 3 e 4 com pendências de execução na VPS (gate/smoke/reconciliação)

## 1. O sintoma que se repete

Erros de pipeline voltam em semanas diferentes, sempre com cara de "novo bug":

| Data | Sintoma | Correção |
| --- | --- | --- |
| 02/12 | "Retomar comercial" → `INVALID_TENANT_STAGE` | #3927 |
| 02/12 | Lead criado não entra na pipeline comercial ("complementação pendente") | #3932 |
| 21/11 | 403 ao mover negócio | #3736 |
| 24/11 | Responsável recusado em etapa sem funções | #3746 |
| 17/11 | Justificativa obrigatória ao mover lead | #3732 |
| 24/10 | Etapa desconhecida no pipeline operacional | #3642 |

**53 commits** tocaram `deals.ts`/telas de pipeline desde 01/10/2026.

## 2. Por que acontece com frequência — causas estruturais

### C1. A etapa do negócio tem 4 fontes de verdade que não se conhecem

- `SYSTEM_STAGES_BY_PIPELINE` (`routes/pipeline_stages.ts`) — o que é semeado por tenant;
- tabela `pipeline_stages` — o que o cliente realmente tem (pode divergir, ser desativado/customizado);
- constantes de ordem (`lib/pipeline-progress.ts`: `COMMERCIAL_STAGE_ORDER`, `PARTNER_STAGE_ORDER`, `EXECUTION_STAGE_ORDER`, `TERMINAL_*`);
- listas no frontend (`PARTNER_STAGES`, rótulos de aquecimento, ordem calculada no `onDrop`).

Somado a isso, o **mesmo campo** `etapa`/`relationshipStage` carrega **sentinelas que não são etapas**
(`aquecimento_retomado`, `aquecimento_nao_lead`, `nao_cliente`). Quando qualquer fonte muda (ex.: separar
Aquecimento em pipeline própria), outra fonte rejeita o valor → **`INVALID_TENANT_STAGE`**.

### C2. A regra mora dentro de um handler de 1.388 linhas

`PATCH /api/deals/:id` tem **15 saídas de erro** com **8 códigos** (`CARD_CLOSED`, `CARD_BACKWARD_FORBIDDEN`,
`INVALID_TENANT_STAGE`, `STAGE_RESPONSIBLE_REQUIRED`, `ACTIVITIES_REQUIRED_BEFORE_STAGE_CHANGE`, `PLANO_*`,
`USE_RESUME_COMMERCIAL_ENDPOINT`). Cada regra nova (responsável, atividade obrigatória, aprovação de
fechamento, retomada) vira mais um estado de erro que os fluxos antigos não conhecem. Não existe um
"validador de transição" único nem catálogo de erros.

### C3. O cliente reimplementa a decisão do servidor

Três exemplos reais viraram bug:

- retomada do aquecimento = `POST /api/deals` + `PATCH { relationshipStage }` (deveria ser 1 comando);
- lead novo = `POST /api/leads` (abre negócio em Aquecimento) + `PATCH { etapa }` (bloqueado);
- drag de parceiro compara ordem no browser com lista local antes de chamar a API.

Quando o servidor endurece a regra, o cliente antigo quebra — e o build não percebe.
**Nenhum arquivo do frontend trata `INVALID_TENANT_STAGE`/`CARD_BACKWARD_FORBIDDEN`**, então o usuário vê o
código cru.

### C4. Os gates não seguram nada

- Frontend: **282 erros de tipo** na `main`; o deploy roda `vite build` (esbuild, sem checar tipo).
- Backend: `tsc -p tsconfig.launch-ci.json` falha por **duas instâncias de `drizzle-orm`** (`@types/pg`
  8.20.0 vs 8.23.1) — o gate real acaba sendo só o `build.mjs`.
- Testes: **90 arquivos** no api-server (5 de deals) rodam e passam, mas **não entram no deploy**;
  GitHub Actions está bloqueado por billing.
- `Dockerfile.deploy` e os scripts de deploy **não estão no repositório** — o gate não é revisável.

### C5. Muitos escritores do mesmo dado

**104 arquivos** escrevem em `dealsTable` (rotas, jobs, webhooks, IA, importação). **11 arquivos** do
frontend chamam `/api/deals` por `fetch` direto. Não há um "comando" de negócio com contrato único.

### C6. Nenhum sinal antes do usuário reclamar

Não há painel por código de erro, nem smoke test depois do deploy. Os `502 Bad Gateway` vistos no console
(janela de restart) e os 4xx de regra se misturam, e o time descobre pelo print do usuário.

## 3. O que fazer — fases, com critério de aceite

### Fase 0 — Parar o sangramento (1–2 dias)

1. **Comando único de movimentação**: `POST /api/deals/:id/move` recebe `{ targetPipeline?, targetStage, ... }`
   e decide no servidor entre *mover*, *retomar*, *transferir* ou *recusar*; resposta padronizada
   `{ action, stage, code?, message? }`. O `PATCH` fica só para campos (título, valor, responsável).
   **Aceite:** nenhuma tela decide transição.
2. **Guarda estática (lint)**: falha o build se o frontend chamar `PATCH /api/deals` com `etapa`/
   `relationshipStage` ou fizer `POST /api/deals` seguido de `PATCH` (a assinatura exata dos bugs #3927 e #3932).
   **Aceite:** o commit do bug antigo falha no lint.
3. **Catálogo de erros** `code → mensagem → ação` compartilhado; toast nunca mostra `Error: CODE`.
   **Aceite:** 100% dos códigos do `deals.ts` mapeados.

### Fase 1 — Fonte única de etapas (2–3 dias)

4. Extrair para um módulo compartilhado (`lib/pipeline-stages`): `stagesByPipeline`, `isSentinel`,
   `TERMINAL_*`, `canMove(from,to,config,rules)`. Backend e frontend importam o mesmo código;
   o frontend deixa de ter `PARTNER_STAGES`/rótulos hardcoded e usa `GET /pipeline-stages`.
   **Aceite:** `grep` não acha mais lista de etapas duplicada fora do módulo.
5. Validação sempre contra a config do tenant, com fallback explícito aos defaults; sentinela nunca é
   tratada como etapa configurável. **Aceite:** teste prova que sentinela nunca gera `INVALID_TENANT_STAGE`.

### Fase 2 — Testes que pegam a regressão (3–4 dias)

6. **Matriz de transição** em tabela: 6 pipelines × (etapa atual × alvo × papel × config do tenant),
   incluindo sentinelas e etapas customizadas.
7. **Fluxos de API ponta a ponta**: criar lead (cada etapa inicial) → card na pipeline certa; retomar
   aquecimento; mover parceiro para trás; duplicidade; reidratação idempotente (`registrationRequestId`).
8. **Teste de contrato do cliente**: exercita os mesmos fluxos via HTTP como o navegador faz.
   **Aceite:** reintroduzir qualquer um dos 6 bugs da tabela quebra a suíte.

### Fase 3 — Gates de deploy (1–2 dias)

9. Consertar `tsc`: `pnpm.overrides` para uma única `@types/pg`/`drizzle-orm`; zerar (ou congelar por
   baseline) os erros do frontend, começando por `components/` e `pages/` de CRM.
10. Rodar `vitest` (subset rápido, ~2 min) + `build.mjs` no deploy; `vite build` já roda.
11. **Smoke test pós-deploy** autenticado na homologação (`:5000`): login de teste → criar lead → mover →
    retomar; falhou ⇒ não promove / rollback. É o que mata os 502 e as regressões silenciosas.
12. Versionar `infra/deploy/` (`Dockerfile.deploy`, scripts, smoke test) no repositório.

### Fase 4 — Dados e observabilidade (contínuo)

13. Reconciliação semanal: negócios em Aquecimento parados, duplicatas "… — Retomada", negócios sem lead,
    cards com etapa fora da config do tenant.
14. Métrica por **código de erro** (pico de `CARD_BACKWARD_FORBIDDEN` = regressão de contrato, não usuário).
15. Regra de PR: toda correção de pipeline entra com caso na matriz de transição.

## 4. Impacto esperado

- **Fase 0+1 (3–5 dias)** elimina a classe dos erros que apareceram em dez/2026.
- **Fase 2+3** impede a reincidência: o bug só chega em produção se a matriz e o smoke passarem.
- Métricas de sucesso: zero `INVALID_TENANT_STAGE` indevido; zero lead criado sem card na pipeline
  escolhida; detecção de regressão antes do usuário (smoke no deploy).

## Execução

### Fase 0 — concluída (v1, 2026-12-02)

**Comando único de movimentação** — `POST /api/deals/:id/move`

- O servidor lê a intenção (`targetStage`, `targetPipeline`, `relationshipStage`) e decide:
  - **move**: mesma pipeline (inclusive etapa interna de Aquecimento/Parceiros);
  - **resume**: saída do Aquecimento para o Comercial (novo processo, transação única);
  - **transfer**: troca de pipeline (Parceiros → Comercial entra aqui).
- A ação executada volta no header `X-Deal-Action`.
- Para não duplicar regra, os handlers existentes foram extraídos para funções nomeadas
  (`transferPipelineHandler`, `resumeCommercialHandler`, `patchDealHandler`) e o `/move` **delega**
  para elas: uma única execução e um único ponto de decisão. O `PATCH` continua disponível para
  campos (título, valor, responsável), mas não é mais usado para transição.

**Guarda estática de contrato** — `artifacts/frontend/scripts/audit-deal-contract.mjs`

- Falha se algum arquivo do frontend fizer `PATCH /api/deals/:id` com `etapa`/`relationshipStage`.
- Ligada no `pretest` do frontend (`pnpm run audit:deal-contract`).
- **Já encontrou um bug latente**: `LeadWorkspace.startAttendance` tentava `PATCH { etapa: "novo" }`
  num card em Aquecimento — receberia 409 `CARD_BACKWARD_FORBIDDEN` ("Iniciar atendimento" falhava).
  Corrigido para o comando único.

**Catálogo de erros** — `artifacts/frontend/src/lib/dealErrorCatalog.ts`

- `code → título → descrição acionável`, com códigos do `/move`, do PATCH, do resume e do transfer.
- Aplicado nos toasts de PipelineRelacionamento e LeadWorkspace; o usuário deixa de ver o código cru.

**Telas migradas para o comando único**

| Tela | Antes | Depois |
| --- | --- | --- |
| PipelineRelacionamento (retomar) | `POST /resume-commercial` | `POST /move { targetPipeline: "comercial" }` |
| PipelineRelacionamento (drag aquecimento/parceiros) | `PATCH { etapa, relationshipStage }` | `POST /move { targetStage / relationshipStage }` |
| LeadWorkspace (avançar etapa) | `PATCH { etapa, handoff }` | `POST /move { targetStage, handoff }` |
| LeadWorkspace (iniciar atendimento) | `PATCH { etapa: "novo" }` | `POST /move { targetStage: "novo" }` |
| NewLeadDialog (etapa inicial) | `PATCH { etapa }` | `POST /move { targetStage }` (só quando diverge) |

**Validação**

| Gate | Resultado |
| --- | --- |
| `node ./build.mjs` (api-server) | **EXIT 0** |
| `vite build` (frontend) | **EXIT 0** |
| `vitest` (deals: stage-responsible, transfer-reassignment, transfer-justification) | **12/12 passed** |
| `audit-deal-contract` | **✓ nenhuma violação** |

Pendente da Fase 0: merge/publicação (o PR dispara o auto-deploy).


<<<<<<< HEAD
### Fase 1 — concluída (v1, 2026-12-02)

**Fonte única** — `artifacts/api-server/src/lib/pipeline-stages.json`

- Guarda a **ordem de avanço**, a **lista/rótulos** de cada pipeline, as **sentinelas**
  (`aquecimento_retomado`, `nao_cliente`, `transferido_execucao`, `transferido_suporte`) e os
  **terminais** (comercial/relacionamento/trabalho).
- `lib/pipeline-progress.ts` deriva `COMMERCIAL/EXECUTION/SUPPORT/PARTNER/AQUECIMENTO/SCOUT_STAGE_ORDER`
  e os `TERMINAL_*` do catálogo, e expõe `isSentinelStage`.
- `routes/pipeline_stages.ts` passa a **semear** execução, suporte, aquecimento, parceiros e scout a
  partir do catálogo (`systemStagesFrom`). O **comercial** continua vindo de `@workspace/db`
  (`SYSTEM_PIPELINE_STAGES`, que carrega perguntas/cores) — divergência registrada como próximo passo.
- `PATCH /api/deals`: guarda **genérica** de sentinela (`USE_RESUME_COMMERCIAL_ENDPOINT` para retomada,
  `STAGE_IS_SENTINEL` para os demais), em vez de tratar só `aquecimento_retomado`.

**Frontend gerado** — `artifacts/frontend/src/lib/pipelineStages.generated.ts`

- Gerado por `scripts/pipeline-stages.mjs` (`--write` / `--check`) a partir do JSON do backend.
- `--check` roda no `pretest`: mudar a fonte sem regerar **quebra o build**.
- `PipelineRelacionamento` deixou de ter `PARTNER_STAGES` e rótulos de aquecimento literais.

**Testes** — `src/__tests__/pipeline-stages-catalog.test.ts` (4)
- ordem histórica de cada pipeline preservada;
- nenhuma sentinela aparece como etapa configurável;
- classificação de sentinelas/terminais;
- arquivo gerado do frontend sincronizado com a fonte.

**Validação:** `build.mjs` **EXIT 0** · `vite build` **EXIT 0** · `vitest` **16/16**
(stage-responsible, transfer-reassignment, transfer-justification, catálogo).


=======
>>>>>>> origin/main
### Fase 2 — concluída (v1, 2026-12-02)

- **Decisão isolada**: `lib/deal-move.ts` (`decideDealMove`) é função pura, sem banco; a rota
  `POST /deals/:id/move` só orquestra (validação → decisão → delegação).
- **Matriz de transição** — `src/__tests__/deal-move-matrix.test.ts` (20 casos): comercial,
  aquecimento, parceiros, execução, suporte, sentinelas (`STAGE_IS_SENTINEL`,
  `USE_RESUME_COMMERCIAL_ENDPOINT`), transferência sem etapa e pedido vazio. Inclui invariantes:
  todas as pipelines móveis recusam pedido vazio e só Aquecimento gera retomada.
- **Contrato de erros** — `src/__tests__/deal-error-contract.test.ts` (3 testes): todo código
  `code: "X"`/`error: "X"` de `deals.ts` precisa existir no catálogo do frontend (allowlist só para
  importação/orçamento). Código novo sem tradução **quebra o teste**. Catálogo em 26 códigos.
- **Guardas estáticas** (Fase 0) completam o contrato do cliente: `audit-deal-contract` +
  `pipeline-stages --check` no `pretest`.

**Limitação registrada:** testes de fluxo HTTP com Postgres real não rodaram nesta sessão (sem
banco/credenciais). A matriz e o contrato cobrem a regra e o contrato; o I/O segue coberto pelos
testes existentes que usam mock (`deals-isolation` — 5 falhas pré-existentes na main, registradas).

**Validação:** `build.mjs` **EXIT 0** · `vitest` **39/39** (matriz, contrato, catálogo, deals).


### Fase 3 — concluída (parcialmente verificável, 2026-12-02)

**Dedupe de dependências (causa dos 659 erros de `tsc`)** — `pnpm.overrides.pg = 8.23.1` no
`package.json` + `pnpm-lock.yaml` regenerado. Antes conviviam `pg@8.20.0` e `pg@8.23.1`, o que
duplicava `drizzle-orm` e tornava os tipos incompatíveis. O lockfile agora resolve **uma única
variante**. A validação final do `tsc` ocorre no próximo `pnpm install` do deploy — esta sessão não
reinstalou dependências para não interferir em outros agentes que compartilham o `node_modules`.

**Gate versionado** — `infra/deploy/gate.sh` (build da API, vitest de contrato/matriz, guardas do
frontend, build do frontend, smoke opcional) + `infra/deploy/README.md` com os pontos exatos de
encaixe nos scripts da VPS (`deploy-backend.sh` / `deploy-frontend-auto.sh`).

**Smoke não destrutivo** — `scripts/smoke-crm.mjs`: healthz, login de teste, catálogo de etapas e
**existência do contrato novo** (`POST /api/deals/:id/move` respondendo `DEAL_NOT_FOUND` para id
inexistente). Não cria nem altera dados.

**Pendente:** plugar o gate nos scripts da VPS e rodar o smoke com credenciais de homologação (sem
SSH nesta sessão).


### Fase 4 — concluída (v1, 2026-12-02)

**Reconciliação somente leitura** — `scripts/reconcile-pipeline.mjs` (usa o catálogo único):
- cards em Aquecimento sem movimentação há 30+ dias por tenant;
- leads com mais de um processo "— Retomada" aberto (duplicatas do fluxo antigo);
- negócios com lead inexistente;
- etapas de relacionamento fora do catálogo (sentinelas incluídas).

Saída texto ou `--json`. **Não altera dados** — qualquer limpeza continua manual/assistida.

**Observabilidade recomendada**: agregar os 4xx por `code` nos logs pino já existentes
(`INVALID_TENANT_STAGE`, `CARD_BACKWARD_FORBIDDEN`, `USE_RESUME_COMMERCIAL_ENDPOINT`, `STAGE_IS_SENTINEL`).
Pico desses códigos = **regressão de contrato**, não erro do usuário; é o sinal para abrir caso na
matriz antes de o cliente reclamar.

**Regra de PR** (registrada em `infra/deploy/README.md`): toda mudança que toca etapa de negócio
entra com caso na matriz de transição ou no contrato de erros, e sem transição decidida no cliente
(o `audit-deal-contract` bloqueia).

**Pendência:** rodar a reconciliação contra o banco de produção/homologação (sem credenciais nesta sessão).


## 5. Decisão pendente

- Ordem autorizada em 02/12/2026 (lote único, Fases 0 → 4). Fases 2, 3 e 4 em andamento.

## Publicação (merge/deploy)

| Fase | PR | Commit na main |
| --- | --- | --- |
| 0 — comando único + guardas + catálogo | [#3937](https://github.com/casaforteicf/vendorai-platform-replit/pull/3937) | `c6575b8a7` |
| 1 — fonte única de etapas | [#3940](https://github.com/casaforteicf/vendorai-platform-replit/pull/3940) | `87ecceb43` |
| 2 — matriz de transição + contrato | [#3941](https://github.com/casaforteicf/vendorai-platform-replit/pull/3941) | `a4e0a6702` |
| 3+4 — gates, dedupe, reconciliação | [#3942](https://github.com/casaforteicf/vendorai-platform-replit/pull/3942) | `dbe4993a2` |

**Evidência de publicação (frontend):** release `index-local-CgTKn-SX.js`
(`Last-Modified` 02/12/2026 19:37:57Z); o chunk `PipelineRelacionamento-local-D02wf4vU.js` chama
`/api/deals/:id/move` e **não** contém mais `resume-commercial` — ou seja, a tela já usa o comando único.

**API:** `GET /api/auth/healthz` → 200. A existência do contrato novo não é verificável sem sessão
(auth global responde 401 até para rota inexistente); o `scripts/smoke-crm.mjs` faz essa checagem
quando houver credenciais.

**Pendências reais:**
1. ~~plugar o gate~~ — **feito** (hook no `deploy-backend.sh`, testado);
2. ~~smoke~~ — **feito** em homologação (4/4);
3. ~~`tsc` com variante única de `pg`~~ — **feito** (EXIT 0 / 0 erros);
4. ~~registrar `last-status`~~ — **feito** (ver seção Contabo);
5. ~~limpar as 4 "Bruno — Retomada"~~ — **feito em 03/12**: 3 arquivadas (`cb0a93d0`, `de0d2109`, `3884d5b2`), mantida `80a71906`;`reconcile-pipeline.mjs` passou a ignorar arquivados;
6. avaliar o backlog de **207** cards parados em Aquecimento (produto/operacional, por tenant).


## Validação na Contabo (02/12/2026, execução real)

Ambiente: o agente roda **dentro da VPS** (`vmi3624448`), acesso root local — sem necessidade de SSH remoto.

**Deploy em execução:** backend e homologação na imagem `vendorai-api:main-3b653370d`
(`last-status`: `OK 20261202-230801 … commit=3b653370d`), frontend na release
`3b653370d…`, `GET /api/auth/healthz` → 200.

**Código do lote na imagem de produção:** `grep` no bundle
`/app/artifacts/api-server/dist/index.mjs` → `deals/:id/move` = 1, `STAGE_IS_SENTINEL` = 2,
`USE_RESUME_COMMERCIAL_ENDPOINT` = 2, `pipeline-stages.json` = 1. **Fases 0–2 estão no ar.**

**`tsc` (a prova que faltava):** checkout isolado em `/tmp/crm-tsc`, `pnpm install --frozen-lockfile`
resolveu **uma única** variante (`drizzle-orm@0.45.2_@types+pg@8.20.0_pg@8.23.1`) e
`tsc -p tsconfig.launch-ci.json --noEmit` → **EXIT 0, 0 erros** (antes: 659). Dedupe confirmado.

**Gate plugado no deploy:** backup `deploy-backend.sh.bak-20261202-crm-gate`; hook roda
`GATE_MODE=api bash deploy-src/infra/deploy/gate.sh` antes do `docker build` e aborta com
"gate CRM FALHOU" (produção intacta). Teste real do gate na VPS: build **EXIT 0**,
**35/35** testes de contrato/matriz, guardas ✓.

**Smoke em homologação** (`SMOKE_BASE_URL=http://127.0.0.1:5000`): **4/4** — healthz, login,
catálogo de etapas (7 em parceiros) e contrato `POST /deals/:id/move` presente. Usuário temporário
de QA criado e **removido** ao final.

**Reconciliação (somente leitura, banco `vendorai_migration_prepare`):**

| Achado | Número |
| --- | --- |
| Negócios em Aquecimento parados 30+ dias | **207** (top: `251bd295`=100, `1d4ea673`=90, `ad0ca98d`=16) |
| Leads com mais de uma "— Retomada" aberta | **1** (tenant `ad0ca98d`, lead `fb89b361…`: **4× "Bruno — Retomada"**) — **limpo em 03/12**: 3 mais antigas arquivadas (`archived_at`, histórico preservado), mantida a mais nova `80a71906`; duplicatas abertas agora = **0** |
| Negócios com lead inexistente | 0 |
| `relationship_stage` nulo em Aquecimento/Parceiros | 194 (legado, cai no default da aba) |
| Total de negócios / em Aquecimento | 539 / 229 |


## Backlog de Aquecimento — visibilidade e operação (03/12/2026)

A reconciliação apontou **207** negócios em Aquecimento sem movimentação há 30+ dias.
Em vez de tratar caso a caso, o problema virou **tela**:

- botão **"Parados 30+ dias"** na pipeline de Aquecimento (mostra a contagem da aba ativa);
- cada card parado exibe **"há N dias sem contato"**;
- com o filtro ligado, a lista é ordenada do mais antigo para o mais recente;
- "Limpar filtros" também desliga esse filtro.

Distribuição do backlog (levantada em 03/12):

| Tenant | Cards | Perfil |
| --- | --- | --- |
| Krafht esquadrias de PVC | 100 | WhatsApp (contato bruto, com telefone) |
| appvendor.ai | 90 | 89 `prospector_auto` (clínicas odontológicas de Curitiba) + 1 WhatsApp |
| Windoor Representações | 16 | **sem responsável** |
| Wolmann Design | 1 | WhatsApp |

- Idade: **126** entre 30–60 dias e **81** entre 60–120 dias (nenhum acima de 120).
- Contato: **201** com telefone; 16 sem responsável.
- Export para operação: `exports/aquecimento-parados-20261203.csv` (tenant, lead, telefone, origem,
  responsável, deal_id, criado_em, dias_parado).


## Data de atualização

2026-12-02
