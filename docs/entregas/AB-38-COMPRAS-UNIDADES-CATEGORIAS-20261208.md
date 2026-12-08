# AB-38 — Compras: unidades legíveis, exclusão/compra pontual e categorias

Atualização: 2026-12-08. Estado: **publicado em produção**.

- PR: #4128 (merge `e43c4b3d5`).
- API: imagem `vendorai-api:main-48268644e` em HOMOLOG + PROD; healthcheck
  **200**; `GET .../restaurante/ingredientes/categorias` = 401 sem token.
- Frontend: release `48268644e`; `PlanejamentoMensal-*.js` contém "Comprar só
  este" e "de comprados".
- Banco: migration `202612081600` aplicada em produção e homologação,
  registrada em `vendorai_schema_migrations`.
- Cobertura da taxonomia medida nos **357 nomes reais** de ingredientes de
  ficha: **348 classificados (97,5%)**; os 9 restantes (pães, hambúrguer,
  sorvete, amêndoas, aroma de fumaça, "Ingredientes a definir") não têm
  categoria na planilha e ficam para o cadastro manual.

## 1. Objetivo

A tela de compras do mês mostrava números crus em unidade base (1.558.936 g),
somava g + ml + un no mesmo cartão, não deixava tirar um item da ordem nem
comprar um item isolado, e não tinha a taxonomia de insumos do hotel.

## 2. Escopo entregue

### 2.1 Unidades legíveis

- `formatarQuantidadeCompra`: g → kg e ml → L a partir de 1.000; abaixo disso
  mantém a unidade base (500 g continua 500 g).
- `totaisPorUnidade`: os cartões "Necessário" e "Comprar" passam a somar por
  família (kg · L · un) em vez de somar g com ml e un.
- Aplicado no **Planejamento integrado** e no **Planejamento mensal** (tabela,
  semanas e cartões). A ordem continua sendo criada na unidade base — a
  conversão é só de apresentação.

### 2.2 Excluir item e compra pontual

- Cada linha da compra mensal tem **Excluir/Restaurar**: o item fica visível e
  marcado "fora da ordem", não entra em "Gerar ordem sugerida" nem nos totais.
- **Comprar só este** cria uma ordem com um único item (quantidade calculada e
  unidade do catálogo), útil quando o item precisa de compra imediata ou quando
  o mês está bloqueado por outro serviço.
- Botão de compra pontual exige insumo vinculado e unidade compatível; caso
  contrário explica o motivo.

### 2.3 Categorias de insumos

- Taxonomia `categoria → subcategoria → item` em
  `categorias-insumo.ts`: Carnes/aves/pescados, Frios e embutidos, Laticínios e
  ovos, Hortifruti, Mercearia, Bebidas e Produção interna, com as
  subcategorias da planilha do hotel.
- Classificação por palavra-chave quando o insumo não tem cadastro (fichas
  antigas sem `insumoId`); o **cadastro sempre vence** o nome.
- `insumos.subcategoria` (migration `202612081600`) e seletores de
  Categoria/Subcategoria no cadastro de Ingredientes (com endpoint
  `GET .../restaurante/ingredientes/categorias`).
- As linhas de necessidade/compra devolvem `categoria` e `subcategoria`; a
  compra mensal mostra a coluna, filtra por categoria e o planejamento
  integrado mostra a classificação sob o nome.

### 2.4 Correção encontrada no caminho

- `Ingredientes.tsx` usava `auth` sem declarar: o botão de gerar compra da
  tela estourava em runtime. Agora `auth` é derivado do usuário/token.

## 3. Arquivos

| Arquivo | Mudança |
|---|---|
| `lib/db/migrations/202612081600_ab_insumo_subcategoria.sql` | coluna `subcategoria` |
| `lib/db/src/schema/insumos.ts` | campo no schema |
| `artifacts/api-server/src/lib/ab/categorias-insumo.ts` | taxonomia + regras |
| `artifacts/api-server/src/lib/ab/categorias-insumo.test.ts` | 5 testes |
| `artifacts/api-server/src/routes/restaurante_ingredientes.ts` | categorias, subcategoria, endpoint |
| `artifacts/api-server/src/routes/ab_planejamento_mensal.ts` | categoria na compra |
| `artifacts/api-server/src/lib/ab/necessidade-planejamento.ts` | categoria na necessidade |
| `artifacts/frontend/src/lib/ab/unidades-compra.ts` | formatação kg/L e totais |
| `artifacts/frontend/src/lib/ab/unidades-compra.test.ts` | 3 testes |
| `artifacts/frontend/src/pages/hotelaria/ab/PlanejamentoMensal.tsx` | unidades, excluir, compra pontual, categoria |
| `artifacts/frontend/src/pages/hotelaria/ab/AbPlanejamento.tsx` | unidades e categoria |
| `artifacts/frontend/src/pages/hotelaria/ab/Ingredientes.tsx` | Categoria/Subcategoria + fix `auth` |

## 4. Impacto e dependências

- Migration aditiva e idempotente; aplicada em produção e homologação antes do
  deploy.
- Sem mudança no cálculo de compra: quantidade e unidade da ordem continuam as
  mesmas; só a leitura muda.
- Sem serviço pago, storage, auth ou RLS.

## 5. Validação executada

| Verificação | Comando | Resultado |
|---|---|---|
| Testes API | `vitest run categorias-insumo + comprado-custo + quantitativo + matriz` | **39 passed** (5 + 8 + 17 + 9) |
| Testes frontend | `vitest run unidades-compra` | **3 passed** |
| Typecheck API | `tsc -p tsconfig.launch-ci.json --noEmit` | exit 0 |
| Build API | `node build.mjs` | exit 0 |
| Build frontend | `pnpm run build` (Vite + audit:bundle) | exit 0 |
| Typecheck frontend | `pnpm run typecheck` | arquivos tocados sem erro |
| DDL | coluna + comentário em transação | OK |

## 6. Publicação

| O que | Evidência |
|---|---|
| PR | #4128 (`e43c4b3d5`) |
| API | `vendorai-api:main-48268644e` em HOMOLOG + PROD |
| Frontend | release `48268644e` |
| Healthcheck | `:5001`/`:5000` = 200 |
| Migration | `202612081600` em prod e homolog |
| Cobertura | 348/357 nomes reais (97,5%) |

## 7. Pendências

1. Agrupar a tabela por categoria (hoje é coluna + filtro) se o volume de
   insumos crescer.
2. Sugestões de compra por fornecedor a partir da categoria.
3. Cadastro em massa de categoria/subcategoria (hoje é por ingrediente, com a
   taxonomia pronta nos seletores).
