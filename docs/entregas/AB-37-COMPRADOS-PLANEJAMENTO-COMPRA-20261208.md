# AB-37 — Comprados entram no planejamento de compra e cotação

Atualização: 2026-12-08. Estado: **publicado em produção**.

- PR: #4111 (merge `499a9e100`).
- API: imagem `vendorai-api:main-024380d60` em HOMOLOG + PROD; healthcheck
  **200**; rotas `/ab/comprados` e `/ab/planejamento/necessidades` respondem
  **401** sem token (montadas e protegidas).
- Frontend: release `5e2b36e88` já traz "de comprados" em `AbPlanejamento` e
  `PlanejamentoMensal`.
- Sem migration neste lote.
- O merge grande de A&B (`b5c1047c2`, AB-41..50) preservou explicitamente os
  comprados do #4111.

## 1. Objetivo

O AB-36 deu insumo, preço e custo ao item comprado. Faltava ele entrar no
**planejamento de compra**: o "Planejamento integrado" e o "Planejamento
mensal" calculavam necessidade só a partir das fichas/cardápios, então os
comprados (chips, coxinha, pão de queijo industrializado…) nunca viravam linha
de compra nem entravam na cotação.

## 2. Escopo entregue

### 2.1 Planejamento integrado (`/ab/planejamento/necessidades`)

- Carrega a matriz confirmada de cada serviço e os itens `comprado=true`.
- Para cada previsão do período: quantidade = porção por hóspede × adultos
  equivalentes; converte para a unidade do insumo do catálogo.
- Soma no mesmo acumulado das fichas (chave insumo + unidade), então a
  necessidade e o "comprar" já saem com estoque descontado.
- Cada linha ganha `comprados` (quanto do necessário veio de comprado).
- Item sem porção, sem insumo ou com unidade incompatível **não entra** e vira
  aviso explícito — nunca quantidade inventada.

### 2.2 Planejamento mensal (`/ab/planejamento/compras-mensal`)

- Mesma lógica, somando por dia e por semana; estoque, pedidos em aberto,
  estoque de segurança, embalagem e mínimo de compra continuam valendo.
- `porInsumo[].comprados` informa a fatia comprada.

### 2.3 Telas

- **Planejamento integrado** e **Planejamento mensal**: a linha do insumo
  mostra "N de comprados", para o operador saber que a necessidade não vem só
  da produção.
- Os botões existentes (**Gerar compra** e **Cotar**) passam a incluir os
  comprados automaticamente, porque leem a mesma lista de necessidades.

## 3. Arquivos

| Arquivo | Mudança |
|---|---|
| `artifacts/api-server/src/routes/ab_planejamento.ts` | comprados no cálculo de necessidades |
| `artifacts/api-server/src/routes/ab_planejamento_mensal.ts` | comprados no plano mensal |
| `artifacts/frontend/src/lib/ab/client.ts` | tipo `comprados?` |
| `artifacts/frontend/src/pages/hotelaria/ab/AbPlanejamento.tsx` | linha "N de comprados" |
| `artifacts/frontend/src/pages/hotelaria/ab/PlanejamentoMensal.tsx` | linha "N de comprados" |

## 4. Impacto e dependências

- Sem migration: usa `insumo_id` e `comprado` já publicados no AB-35/AB-36.
- Depende da previsão confirmada do serviço (mesma base do custo e do
  quantitativo) e da matriz confirmada.
- Não muda o motor preditivo (`/ordens-compra/gerar`), que trabalha com
  histórico de consumo — ver pendência 1.

## 5. Validação executada

| Verificação | Comando | Resultado |
|---|---|---|
| Testes unitários A&B | `vitest run comprado-custo + quantitativo + matriz` | **34 passed** |
| Typecheck API | `tsc -p tsconfig.launch-ci.json --noEmit` | exit 0 |
| Build API | `node build.mjs` | exit 0 |
| Build frontend | `pnpm run build` (Vite + audit:bundle) | exit 0 |
| Typecheck frontend | `pnpm run typecheck` | arquivos tocados sem erro |

## 6. Publicação

| O que | Evidência |
|---|---|
| PR | #4111 (`499a9e100`) |
| API | `vendorai-api:main-024380d60` em HOMOLOG + PROD |
| Frontend | release `5e2b36e88` (contém "N de comprados") |
| Healthcheck | `:5001`/`:5000` = 200 |
| Rotas | `/ab/comprados` e `/ab/planejamento/necessidades` = 401 sem token |
| Migration | nenhuma (usa `comprado`/`insumo_id` do AB-35/36) |

## 7. Pendências e próximo passo

1. **Motor preditivo** (`POST /ab/ordens-compra/gerar`): continua baseado em
   histórico de consumo/estoque. Integrar comprados ali exige definir se o
   comprado participa do histórico de consumo — decisão de produto.
2. **Dias sem cardápio no mensal**: uma previsão sem cardápio ainda bloqueia a
   criação da ordem mensal (`servicosPendentes`), mesmo que existam comprados
   naquele dia. O fluxo atual exige o cardápio do dia; revisar no próximo lote.
3. Conferir em `/hotelaria/restaurante/planejamento` que os insumos dos itens
   comprados aparecem nas necessidades e no botão "Gerar compra", com a marca
   "N de comprados".
