# AB-36 — Item comprado: insumo de compra, custo no serviço e lista de compra

Atualização: 2026-12-08. Estado: **publicado em produção**.

- PRs: #4101 (merge `aaac99c1a`) e #4102 (merge `00f649de4`, mesmo conteúdo).
- API: imagem `vendorai-api:main-aaac99c1a` em HOMOLOG + PROD; release
  seguinte `a18b7858b` mantém o mesmo código.
- Frontend: release `a18b7858b1a40fadc12edc41db23724bbf8e070e`; bundles de
  `ServicoDialog` e `BriffingPrint` contêm os textos novos.
- Banco: migration `202612081200` aplicada em `vendorai_migration_prepare`
  (prod) e `vendorai_homolog_v2` (homolog), registrada em
  `vendorai_schema_migrations` com checksum
  `d9b7d5bdc0a250b0d3625be4e8f69d33f4b533e75d6a062c0be5adf73b4e3b7b`.
- Healthcheck: `:5001` e `:5000` = **200**; `GET /ab/comprados` sem token =
  **401** (rota montada, protegida).

## 1. Objetivo

O AB-35 tirou o item comprado de fornecedor da lista de "sem ficha". Faltava o
elo com o dinheiro: o item tinha quantidade (porção × pax), mas não tinha preço,
então o custo estimado do serviço continuava "Não apurado". Também faltava o
item aparecer no papel do serviço (briefing impresso) como **compra/separo**,
sem entrar na demanda de produção.

## 2. Escopo entregue

### 2.1 Dados

- `ab_cardapio_matriz_itens.insumo_id` (migration `202612081200`, aditiva e
  idempotente) + índice por tenant.
- CHECK `ab_cardapio_matriz_itens_comprado_insumo_check`: insumo só existe em
  item comprado. Sem FK dura, como o vínculo de ficha; a API valida o tenant e
  o catálogo (`catalogo='restaurante'`).

### 2.2 Cálculo puro (`comprado-custo.ts`)

- Conversão explícita entre a medida do cardápio (unidade, kg, litro…) e a
  unidade base do insumo (g, ml, un): massa, volume e contagem não se
  misturam.
- `custoDoComprado` devolve `{ custo, quantidadeNoInsumo, motivo }`; unidade
  incompatível ou preço ausente vira **motivo**, nunca zero silencioso.
- `quantidadeComprada(base, porçãoPorPax)` — a quantidade a comprar.

### 2.3 API

- `PATCH .../matrizes/:id/itens/:itemId` aceita `insumoId`; recusa insumo em
  item que não é comprado e insumo de outro tenant; desmarcar "comprado" (ou
  vincular ficha) limpa o insumo.
- `GET /ab/comprados?data=&servico=` — comprados do dia com quantidade
  (porção × adultos equivalentes da previsão), insumo, preço, custo e
  pendências. Base é a **previsão confirmada**, a mesma do custo projetado.
- `GET /ab/insumos` passa a devolver `precoUnitario` (hint na tela).
- `GET /ab/financeiro/projetado` soma os comprados ao custo do serviço, com
  `origem: "comprado"` e `unidade`, inclusive quando não há cardápio salvo
  (matriz + previsão bastam). Duas fontes de pendência: porção por hóspede
  ausente e insumo/preço/unidade incompatível.

### 2.4 Telas

- **Matriz semanal**: item comprado ganha o seletor "Insumo de compra" (com
  preço/unidade no rótulo) e o aviso "Sem insumo: a compra fica fora do custo".
- **Diálogo do serviço**: painel "Itens comprados (comprar)" com quantidade,
  insumo e custo por item; o custo do serviço passa a incluir os comprados; a
  lista "custo por prato" mostra a unidade de compra.
- **Briefing impresso** (`BriffingPrint`): bloco "Comprados de fornecedor
  (comprar/separar)" por serviço/dia, com item, insumo e quantidade. Eles não
  entram na demanda de insumos nem nas carnes para descongelar.

## 3. Arquivos

| Arquivo | Mudança |
|---|---|
| `lib/db/migrations/202612081200_ab_item_comprado_insumo.sql` | coluna, CHECK e índice |
| `lib/db/src/schema/operations_ab_conclusao.ts` | `insumoId` + constraint |
| `artifacts/api-server/src/lib/ab/comprado-custo.ts` | conversão e custo puros |
| `artifacts/api-server/src/lib/ab/comprado-custo.test.ts` | 8 testes |
| `artifacts/api-server/src/routes/ab_cardapio_matrizes.ts` | PATCH + `GET /ab/comprados` |
| `artifacts/api-server/src/routes/ab_financeiro.ts` | comprados no CMV projetado |
| `artifacts/api-server/src/routes/ab_insumo_produto.ts` | preço no catálogo |
| `artifacts/frontend/src/lib/ab/client.ts` | `precoUnitario` no tipo |
| `artifacts/frontend/src/pages/hotelaria/ab/MatrizCardapio.tsx` | seletor de insumo |
| `artifacts/frontend/src/pages/hotelaria/ab/ServicoDialog.tsx` | painel comprados + custo |
| `artifacts/frontend/src/pages/hotelaria/ab/BriffingPrint.tsx` | bloco no impresso |

## 4. Impacto e dependências

- Aditivo: sem coluna/tabela removida; item que não é comprado não muda.
- Depende do AB-35 (`comprado` e grupo de quantitativo) já publicado.
- Não altera `ab_cardapio_itens`: o cardápio de produção continua exigindo
  ficha. O comprado aparece na matriz, no diálogo e no impresso como compra —
  decisão registrada na seção 7.
- Sem serviço pago novo, sem mudança de storage/auth/RLS.

## 5. Validação executada

| Verificação | Comando | Resultado |
|---|---|---|
| Testes unitários | `vitest run src/lib/ab/comprado-custo.test.ts ...quantitativo... ...matriz...` | **34 passed** (8 + 17 + 9) |
| Typecheck API | `tsc -p tsconfig.launch-ci.json --noEmit` | **exit 0** |
| Build API | `node build.mjs` | **exit 0** |
| Build frontend | `pnpm run build` (Vite + audit:bundle) | **exit 0** |
| Typecheck frontend | `pnpm run typecheck` | arquivos tocados sem erro (o repositório mantém erros antigos fora do escopo, ex.: `Recebimento` duplicado em `client.ts`) |
| DDL + CHECK | transação com `ROLLBACK` no banco de homologação | coluna, CHECK e índice OK |
| Migration | aplicada antes do deploy em produção e homologação | ver seção 6 |

## 6. Publicação

| O que | Evidência |
|---|---|
| PRs | #4101 (`aaac99c1a`) e #4102 (`00f649de4`, duplicado idêntico) |
| API | `vendorai-api:main-aaac99c1a` em HOMOLOG + PROD (release seguinte `a18b7858b`) |
| Frontend | release `a18b7858b`; `ServicoDialog-*.js` e `BriffingPrint-*.js` com os textos novos |
| Banco | `202612081200` registrada em prod e homolog, checksum `d9b7d5bdc0a2…` |
| Healthcheck | `:5001`/`:5000` = 200; `/ab/comprados` sem token = 401 |

A migration foi aplicada **antes** do deploy de propósito: o código novo faz
`select *` na matriz e a coluna precisa existir para não haver janela de erro.

## 7. Pendências e próximo passo

1. **Ordem de compra automática**: o comprado já tem quantidade, insumo e
   custo, mas a geração de ordem de compra continua vinda do planejamento por
   ficha. Ligar os comprados às ordens/cotações é o próximo lote.
2. **Cardápio de produção**: por decisão deste lote, `ab_cardapio_itens`
   continua exigindo ficha. O comprado aparece no impresso como "comprar/
   separar", não como preparação.
3. Conferir em `/hotelaria/restaurante/cardapios-matriz` que, ao escolher o
   insumo de um comprado, o painel "Itens comprados" do serviço mostra
   quantidade e custo e que o "Custo estimado do serviço" deixa de ser
   "Não apurado" quando há preço.
