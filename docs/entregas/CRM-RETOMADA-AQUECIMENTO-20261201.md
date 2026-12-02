# CRM-RETOMADA-AQUECIMENTO — "Retomar comercial" falhava com INVALID_TENANT_STAGE (2026-12-01)

- **Lote:** CRM-RETOMADA-AQUECIMENTO
- **Versão:** v1
- **Solicitante:** Marcos Reisdorfer — print de `pipeline-relacionamento/aquecimento` com o toast
  "Não foi possível retomar o comercial" e o console com `PATCH /api/deals/36bb1bd9-…: 422 (Unprocessable Entity)`.
- **Status:** implementado, validado tecnicamente (builds) e **mergeado na `main`** (`8429c5413`);
  **publicação pendente** — o auto-deploy ainda não publicou esta release.
- **Branch:** `fix/pipeline-aquecimento-retomada` (commits `f21c85ff0`, `f6957e201`, merge `b78bd6ad8`).
- **PR:** [#3927](https://github.com/casaforteicf/vendorai-platform-replit/pull/3927) — squash-merge
  em `main` às 15:03Z de 02/12/2026 (12:03 -03).

## Sintoma

Na página **Pipeline → Aquecimento**, o botão **Retomar comercial** do card de aquecimento
falhava com `INVALID_TENANT_STAGE` (422). O card continuava em "Leads em aquecimento" e o
console registrava a falha do `PATCH /api/deals/:id`.

## Causa raiz

1. `PipelineRelacionamento.tsx` fazia a retomada em **duas chamadas independentes**:
   `POST /api/deals` (criava o card "… — Retomada" em `novo`) e, em seguida,
   `PATCH /api/deals/:id` com `{ relationshipStage: "aquecimento_retomado" }`.
2. No backend, `PATCH /api/deals/:id` resolve a etapa de destino **somente entre as etapas
   configuradas** de `pipeline_stages` para o pipeline do tenant (`configuredRelationshipStageMove`).
   `aquecimento_retomado` é um **estado terminal de relacionamento** (sentinela de histórico, em
   `TERMINAL_RELATIONSHIP_STAGES`), **não** uma etapa configurável: `systemStagesForTenant("aquecimento")`
   semeia apenas `aquecimento_lead`, `aquecimento_cliente` e `aquecimento_nao_lead`.
   Resultado: `target = null` → **422 INVALID_TENANT_STAGE**.
3. Efeito colateral: como o `POST` acontece **antes** do `PATCH`, a oportunidade "… — Retomada"
   **já era criada** em `novo` a cada clique que falhava, deixando o card antigo aberto e o
   processo comercial duplicado.

O fluxo correto já existia e é usado pelo **LeadWorkspace**: `POST /api/deals/:id/resume-commercial`,
que numa única transação cria o processo em `novo`, marca o card de aquecimento como
`aquecimento_retomado`, grava a atividade de passagem e valida o responsável.

## O que mudou

**Frontend — `artifacts/frontend/src/pages/PipelineRelacionamento.tsx`**
- `resumeCommercial` passou a chamar **`POST /api/deals/:id/resume-commercial`** (handoff atômico),
  com responsável = responsável do card (ou o usuário logado), atividade de passagem
  "Retomada comercial — <título>" e observação de passagem.
- Toast diferente para `alreadyResumed` ("Atendimento já retomado").
- O helper `api()` agora prioriza `body.message` sobre `body.error`, para o toast mostrar a
  mensagem de negócio em vez do código cru (ex.: `STAGE_RESPONSIBLE_REQUIRED`).

**Backend — `artifacts/api-server/src/routes/deals.ts`**
- `PATCH /api/deals/:id` rejeita `relationshipStage = "aquecimento_retomado"` com
  **422 `USE_RESUME_COMMERCIAL_ENDPOINT`** e mensagem acionável, em vez do genérico
  `INVALID_TENANT_STAGE`. O PATCH isolado nunca deve mover para o sentinela terminal.
- `POST /api/deals/:id/resume-commercial` ganhou **reparo de retomada parcial**: se já existe um
  processo aberto com o título "… — Retomada" do mesmo card (criado pelo fluxo antigo antes da
  falha), ele é **reaproveitado** — o card de aquecimento é encerrado e **nenhuma nova** oportunidade
  é duplicada. Resposta com `alreadyResumed: true`.

## Impacto e dependências

- Arquivos: `artifacts/frontend/src/pages/PipelineRelacionamento.tsx`,
  `artifacts/api-server/src/routes/deals.ts`, este registro.
- Sem migração de banco, sem mudança de contrato público (o endpoint de retomada já existia).
- O LeadWorkspace (`entrega` do mesmo fluxo) não muda.
- Compatibilidade: durante a janela entre deploy do backend e do frontend, o cliente antigo recebe
  a mensagem nova (`USE_RESUME_COMMERCIAL_ENDPOINT`) no lugar de `INVALID_TENANT_STAGE`; após o
  deploy do frontend, a retomada passa a funcionar e repara a duplicata criada antes.

## Testes e build

| Gate | Comando | Resultado |
| --- | --- | --- |
| Backend (gate real) | `cd artifacts/api-server && node ./build.mjs` | **EXIT 0** (`⚡ Done in 6270ms`; 7501ms revalidando a árvore já com a `main` de 02/12 mergeada) |
| Frontend build (gate do deploy) | `cd artifacts/frontend && npx vite build --config vite.config.ts` | **EXIT 0** (`✓ built in 1m 15s`; `1m 25s` revalidando a árvore já com a `main` de 02/12 mergeada) |
| Frontend tipos | `cd artifacts/frontend && npx tsc -p tsconfig.json --noEmit` | **282 erros PRÉ-EXISTENTES** na `main` (arquivos não tocados; ex.: `Briffing.tsx` usa `setAviso` sem declarar). **`PipelineRelacionamento.tsx` sem nenhum erro** (grep do log completo). |
| Backend tipos (`launch-ci`) | `cd artifacts/api-server && ../../node_modules/.bin/tsc -p tsconfig.launch-ci.json --noEmit` | **FALHA PRÉ-EXISTENTE de ambiente** — duplicidade de instância `drizzle-orm` (`@types/pg` 8.20.0 vs 8.23.1) em dezenas de arquivos (61 em `launchCommandCenter.ts`, etc.). **`deals.ts` sem nenhum erro** (grep do log completo). O mesmo comando também falha no checkout intacto (HEAD), sem esta alteração. |

Validação por leitura do fluxo: `PATH` da retomada → `deals.ts` (valida lead ativo, responsável ativo,
`etapa === "em_aquecimento"`), transação única, `relationshipStage = aquecimento_retomado`.
Não houve execução em runtime nesta sessão (sem acesso SSH à Contabo nem credenciais de banco).

## Homologação / publicação

- Homologação: **pendente** (sem acesso SSH à Contabo nesta sessão — chave indisponível para
  `root@31.220.96.205`; só foi possível observar o site público).
- **Merge:** PR #3927 mergeado (squash) em `main` como `8429c5413`.
- **Publicação: pendente.** Evidência observada no site público: `Last-Modified` do
  `index.html` segue **02/12/2026 14:40:36Z** (11:40 -03), *anterior* ao merge (15:03Z); o bundle
  servido é `index-local-Dri20NF2.js` e o chunk `PipelineRelacionamento-local-ClOhVcqb.js`
  **não** contém `resume-commercial` — ou seja, a correção ainda **não** está no ar.
  O lock do deploy (`deploy.lock`) é compartilhado com o backend e com a publicação de outro
  fluxo de infraestrutura que está em andamento (`FIX-IA-OPENAI-ENV`), então não foi forçado
  `FORCE=1` para não interferir no outro agente.
- `GET /api/auth/healthz` → **200** (API no ar, mas sem como confirmar a imagem/deploy pela web).

## Pendências e próximo passo

1. Confirmar/forçar o auto-deploy quando o fluxo de infraestrutura terminar
   (`cat /opt/vendorai/deploy-state/last-status` e `last-frontend-status`;
   `FORCE=1 bash /opt/vendorai/deploy-frontend-auto.sh` para o frontend e
   `FORCE=1 bash /opt/vendorai/deploy-backend.sh` para a API).
2. Depois do deploy, no card em Aquecimento afetado (Bruno), clicar **Retomar comercial**: o card
   é encerrado e a oportunidade "… — Retomada" já existente é reaproveitada.
3. Conferir se ficaram **duplicatas** de "… — Retomada" em `Novo` criadas pelos cliques anteriores;
   se houver mais de uma, excluir as excedentes no Comercial (Operação assistida).
4. Os `502 Bad Gateway` vistos no console (`/api/tenants/…`) **não** fazem parte deste defeito
   (respostas de gateway, provavelmente de uma janela de deploy/restart); acompanhar se repetem.

## Data de atualização

2026-12-02
