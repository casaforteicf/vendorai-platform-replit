# CRM-RETOMADA-AQUECIMENTO — "Retomar comercial" falhava com INVALID_TENANT_STAGE (2026-12-01)

- **Lote:** CRM-RETOMADA-AQUECIMENTO
- **Versão:** v1
- **Solicitante:** Marcos Reisdorfer — print de `pipeline-relacionamento/aquecimento` com o toast
  "Não foi possível retomar o comercial" e o console com `PATCH /api/deals/36bb1bd9-…: 422 (Unprocessable Entity)`.
- **Status:** implementado, validado tecnicamente (builds), **mergeado na `main`** (`8429c5413`) e
  **publicado no frontend** às 12:25 -03 de 02/12/2026 (release `index-local-C7U4Aii1.js`,
  chunk `PipelineRelacionamento-local-BfzS8Vm-.js` com `resume-commercial`).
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
- **Publicação (frontend): confirmada** no site público. `Last-Modified` do `index.html` passou a
  **02/12/2026 15:25:32Z** (12:25 -03) — depois do merge (15:03Z) — e o bundle
  `index-local-C7U4Aii1.js` → `AppLegacy-local-i0JnPrcU.js` →
  `PipelineRelacionamento-local-BfzS8Vm-.js` contém `POST /api/deals/:id/resume-commercial` e a
  atividade "Retomada comercial — …". (Antes, às 12:14 -03, o site ainda servia
  `index-local-Dri20NF2.js`, sem a correção; o deploy entrou entre 12:25 e 12:26 -03.)
- **API:** `GET /api/auth/healthz` → **200** (`{"status":"ok"}`). O header `X-VendorAI-Revision`
  responde `unknown` (o container não define `GIT_COMMIT_SHA`), então **não é possível** confirmar
  pela web qual imagem está rodando; a validação da imagem depende de
  `cat /opt/vendorai/deploy-state/last-status` na VPS (sem SSH nesta sessão).

## Pendências e próximo passo

1. Conferir na VPS `cat /opt/vendorai/deploy-state/last-status` (backend) e
   `cat /opt/vendorai/deploy-state/last-frontend-status` para registrar a imagem publicada.
2. Depois do deploy, no card em Aquecimento afetado (Bruno), clicar **Retomar comercial**: o card
   é encerrado e a oportunidade "… — Retomada" já existente é reaproveitada.
3. Conferir se ficaram **duplicatas** de "… — Retomada" em `Novo` criadas pelos cliques anteriores;
   se houver mais de uma, excluir as excedentes no Comercial (Operação assistida).
4. Os `502 Bad Gateway` vistos no console (`/api/tenants/…`) **não** fazem parte deste defeito
   (respostas de gateway, provavelmente de uma janela de deploy/restart); acompanhar se repetem.

## Data de atualização

2026-12-02
