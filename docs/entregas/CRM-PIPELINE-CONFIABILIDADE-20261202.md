# Plano — Confiabilidade da Pipeline CRM (2026-12-02)

Lote: **CRM-PIPELINE-CONFIABILIDADE** · Status: **planejado** (nenhuma alteração de código neste documento)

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

## 5. Decisão pendente

- Confirmar a ordem (Fase 0 → 4) e autorizar o início pela **Fase 0** (1 PR pequeno + lint + catálogo).

## Data de atualização

2026-12-02
