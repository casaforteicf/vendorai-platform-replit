# MKT-CAPA-IA — capa de campanha gerada por IA + guarda de exibição do anúncio

Atualização: 2026-11-30. Branch: `feat/mkt-capa-ia` (base `origin/main` `9e42ca1cd`).
Estado: **implementado e validado tecnicamente localmente** (build + testes). Sem homologação; merge/deploy na sequência deste lote.

## 1. Pedido

Depois do lote `MKT-TEXTO-REPETIDO`, a campanha aprovada ainda abria com
**“Capa da campanha” vazia** (só “Adicionar capa”, upload manual) e o card do
anúncio continuava exibindo a parede de texto repetido em telas abertas antes
do deploy. Pedido do solicitante: *“precisa colocar a IA para gerar o material,
desde a capa e tudo mais”*.

## 2. O que foi entregue

| # | Entrega | Arquivo |
|---|---|---|
| F1 | **Capa de campanha por IA**: `POST /api/tenants/:tenantId/media-plan/:planId/campaigns/:campaignId/cover` monta o prompt a partir do briefing real (produto, público, oferta, mensagem, região) e gera a imagem com os modelos do tenant (`gpt-image-1`, fallback `chatgpt-image-latest` e tamanho 1024×1024). A imagem é gravada no Object Storage e **registrada na Biblioteca de Mídias** (`captureGeneratedMedia`), e vira `coverUrl` da campanha. | `artifacts/api-server/src/services/media-plan-campaign-cover.ts`, `artifacts/api-server/src/routes/media_plan.ts` |
| F2 | Prompt com regras do produto: **sem texto, letra, logo, marca d'água, interface falsa, preço/selo inventado**; composição horizontal com respiro para o título. Texto do briefing passa pelo sanitizador do lote anterior (repetição não vira prompt). | idem |
| F3 | Tela da campanha: botão **“Gerar com IA”** (e “Gerar outra” quando já existe capa) com estado de geração, aviso de sucesso e erro legível; “escolher da Biblioteca” e “Remover” continuam disponíveis. | `artifacts/frontend/src/pages/CampanhasHub.tsx` |
| F4 | **Guarda de exibição** no card do anúncio: resumo da segmentação, títulos e descrições passam por `clampDisplayText` (colapsa repetição + limita tamanho) na renderização. É a última barreira: mesmo com resposta antiga em cache, a tela não mostra parede de texto. Não altera nada salvo. | `artifacts/frontend/src/lib/text-display.ts`, `artifacts/frontend/src/pages/Ads.tsx` |

## 3. Validação executada

| Verificação | Comando | Resultado |
|---|---|---|
| Prompt da capa (briefing, regras, repetição, fallback, direção extra) | `vitest run src/services/media-plan-campaign-cover.test.ts` | **5/5 OK** |
| Guarda de exibição (parede do print, limite, texto normal) | `vitest run src/lib/text-display.test.ts` | **3/3 OK** |
| Gate de bundle da API | `node ./build.mjs` | **EXIT 0** |
| Build do frontend | `npx vite build --config vite.config.ts` | **EXIT 0** |
| Gate `tsc` (CLAUDE.md) | `tsc -p tsconfig.launch-ci.json --noEmit` | **NÃO passou**: 657 erros **pré-existentes** de dependência; **0** nos arquivos do lote |

## 4. O que NÃO foi validado

- A chamada real de geração de imagem **não foi executada** (exige a chave
  OpenAI do tenant e gastaria imagem). O teste cobre o prompt e o contrato; a
  chamada ao provedor é a mesma já usada pelo Content Studio.
- Sem acesso à Contabo: nenhuma verificação de homologação.
- Custo: cada clique em “Gerar com IA” gera **uma** imagem na conta do tenant.

## 5. Próximos passos

1. Abrir a campanha e clicar em **“Gerar com IA”** na capa; conferir a imagem na
   Biblioteca de Mídias.
2. Reabrir **Marketing → Anúncios** depois do deploy: o card não deve mais
   exibir repetição (backend + guarda de exibição).
3. Se a capa sair fora do padrão visual, usar “Gerar outra” (a direção é
   recalculada) ou trocar pela Biblioteca.

## 6. Arquivos alterados

- `artifacts/api-server/src/services/media-plan-campaign-cover.ts` (novo)
- `artifacts/api-server/src/services/media-plan-campaign-cover.test.ts` (novo)
- `artifacts/api-server/src/routes/media_plan.ts`
- `artifacts/frontend/src/lib/text-display.ts` (novo)
- `artifacts/frontend/src/lib/text-display.test.ts` (novo)
- `artifacts/frontend/src/pages/Ads.tsx`
- `artifacts/frontend/src/pages/CampanhasHub.tsx`
