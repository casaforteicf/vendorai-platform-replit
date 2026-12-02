# CRM-LEAD-ENTRADA-PIPELINE — novo lead não entrava na Pipeline comercial (2026-12-02)

- **Lote:** CRM-LEAD-ENTRADA-PIPELINE
- **Versão:** v1
- **Solicitante:** Marcos Reisdorfer — print do toast
  "Lead criado; complementação pendente — A retomada de Aquecimento/Parceiros cria um novo processo…"
  e a frase "mas não está entrando na Pipeline".
- **Status:** implementado, validado tecnicamente (builds), **mergeado** (`4c687758a`) e
  **publicado no frontend** (release `index-local-BbgkBYy0.js`, 02/12/2026 15:52:29Z / 12:52 -03).
- **PR:** [#3932](https://github.com/casaforteicf/vendorai-platform-replit/pull/3932).

## Sintoma

Ao cadastrar um lead pelo formulário **Novo lead** com **Etapa inicial = Novo** (ou Qualificado),
aparecia o toast vermelho "Lead criado; complementação pendente" e o negócio **não aparecia** na
pipeline Comercial — ficava apenas em `Pipeline → Aquecimento`.

## Causa raiz

1. `POST /api/leads` **sempre** cria o negócio automático em `em_aquecimento`
   (`leads.ts`, bloco "Auto-create deal in pipeline (aquecimento)").
2. O `NewLeadDialog` lê a **Etapa inicial** (padrão `novo`) e, depois de criar o lead, tenta
   configurar o negócio automático com `PATCH /api/deals/:id { etapa }`
   (`syncInitialDeal`).
3. Desde a separação de Aquecimento em pipeline própria, esse PATCH é **bloqueado** quando o card
   está em `em_aquecimento`/`parceiro` → **409 `CARD_BACKWARD_FORBIDDEN`** com a mensagem
   "A retomada de Aquecimento/Parceiros cria um novo processo; o card anterior permanece no histórico."
4. Resultado: o lead é criado (a primeira chamada passa), a complementação falha e o negócio fica
   em Aquecimento — nunca entra na pipeline comercial escolhida.

## O que mudou

**Backend — `artifacts/api-server/src/routes/leads.ts`**
- `POST /api/leads` aceita `dealStage` opcional (`em_aquecimento` | `novo` | `qualificado`) e cria o
  negócio automático **já na etapa pedida**. Sem o campo (importações, integrações, formulários
  públicos), o padrão continua `em_aquecimento` — nenhuma automação antiga muda de comportamento.
- Valor inválido → **422** com mensagem clara.

**Frontend — `artifacts/frontend/src/components/NewLeadDialog.tsx`**
- Envia `dealStage: values.dealStage` no `POST /api/leads` (o campo não faz parte do contrato
  gerado do cliente HTTP; vai tipado por interseção, sem `any`).
- O `PATCH` de complementação (`syncInitialDeal`) continua existindo para nome/valor do negócio,
  mas deixa de ser a única forma de escolher a etapa — e não colide mais com o bloqueio de
  Aquecimento.

## Impacto e dependências

- Arquivos: `artifacts/api-server/src/routes/leads.ts`,
  `artifacts/frontend/src/components/NewLeadDialog.tsx`, este registro.
- Sem migração, sem mudança de contrato obrigatória (campo opcional).
- Leads já criados antes da correção continuam em Aquecimento: para eles o caminho é
  `Pipeline → Aquecimento → Retomar comercial` (fluxo reparado no lote CRM-RETOMADA-AQUECIMENTO).
- `createDealForExisting` (lead duplicado reaproveitado) não muda.

## Testes e build

| Gate | Comando | Resultado |
| --- | --- | --- |
| Backend (gate real) | `cd artifacts/api-server && node ./build.mjs` | **EXIT 0** (`⚡ Done in 7136ms`) |
| Frontend build (gate do deploy) | `cd artifacts/frontend && npx vite build --config vite.config.ts` | **EXIT 0** (`✓ built in 1m 15s`) |
| Backend tipos | `tsc -p tsconfig.launch-ci.json --noEmit` | **FALHA PRÉ-EXISTENTE** (instâncias duplicadas de `drizzle-orm` no ambiente); **`leads.ts` sem erros** |
| Frontend tipos | `tsc -p tsconfig.json --noEmit` | **FALHA PRÉ-EXISTENTE** (~282 erros na main em arquivos não tocados); **`NewLeadDialog.tsx` sem erros** |

Sem execução em runtime nesta sessão (sem SSH à Contabo nem credenciais de banco).

## Homologação / publicação

- **Merge:** PR #3932 mergeado (squash) em `main` como `4c687758a`.
- **Publicação (frontend): confirmada.** Release `index-local-BbgkBYy0.js`
  (`Last-Modified` 02/12/2026 **15:52:29Z** = 12:52 -03). O chunk
  `NewLeadDialog-local-Dj0aroZM.js` contém `data:{...ga,dealStage:d.dealStage}` no `POST /api/leads`,
  e o chunk `PipelineRelacionamento-local-B1Cu1zOk.js` continua com `resume-commercial` (lote
  CRM-RETOMADA-AQUECIMENTO).
- **API:** `GET /api/auth/healthz` → 200. A imagem em execução não é legível pela web
  (`X-VendorAI-Revision: unknown`); a confirmação do backend depende de
  `cat /opt/vendorai/deploy-state/last-status` na VPS.
- Sem teste funcional em runtime nesta sessão (sem credenciais/sessão autenticada).

## Pendências e próximo passo

1. Mergear o PR (dispara o auto-deploy).
2. Depois do deploy, cadastrar um lead de teste com **Etapa inicial = Novo** e confirmar que o card
   aparece na pipeline Comercial (e não em Aquecimento), com o toast "Lead e negócio criados".
3. Para os leads já presos em Aquecimento, usar **Retomar comercial** (fluxo do lote
   CRM-RETOMADA-AQUECIMENTO).

## Data de atualização

2026-12-02
