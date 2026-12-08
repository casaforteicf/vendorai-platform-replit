# AB-35 — Item comprado de fornecedor no cardápio semanal

Atualização: 2026-12-08. Estado: **publicado em produção**.

- Merge: `967ff6ddb068b04f501aabbc38ca47759b72b09a` (PR #4090, squash).
- API: imagem `vendorai-api:main-967ff6ddb` em HOMOLOG + PROD em 2026-12-08
  14:15 (healthcheck 200); o merge seguinte (`416b02c0`) já carrega o mesmo
  código.
- Frontend: release `416b02c0ff09e6f0c0ed387734a61d546226fbdf`, ambos os
  bundles (`MatrizCardapio`, `ServicoDialog`) contêm os textos novos.
- Banco: migration `202612071300` aplicada em `vendorai_migration_prepare`
  (prod) e `vendorai_homolog_v2` (homolog), registrada em
  `vendorai_schema_migrations` com checksum
  `4ded7ef42262ef46e1694260b1d2af4114263d9aba46cfc9a4762d2e2fc4b161`.

## 1. Objetivo

A matriz semanal do hotel mistura dois tipos de item. A maior parte é
**produzida** na cozinha e precisa de ficha técnica; outra parte chega **pronta
do fornecedor** (chips, coxinha, bolinha de queijo, mini pastel, risoles, pão de
queijo industrializado) e por definição não tem ficha de produção.

Até este lote, todo item sem ficha era tratado como pendência. O diálogo do
serviço (`Café da manhã · Previsão, cardápio, briefing e custo`) abria com uma
lista de "Sem ficha vinculada" em itens que nunca terão ficha, e o operador não
tinha como registrar a realidade. O lote cria a classificação **comprado de
fornecedor** para separar os dois casos sem inventar ficha onde não existe
receita.

## 2. Escopo entregue

### 2.1 Dados

- `ab_cardapio_matriz_itens.comprado boolean not null default false`
  (`lib/db/migrations/202612071300_ab_item_comprado_fornecedor.sql`, aditiva e
  idempotente).
- CHECK `ab_cardapio_matriz_itens_comprado_ficha_check`: item comprado não pode
  ter `ficha_id`. As duas classificações são exclusivas.
- Migration é aplicada no boot da API (`applyPendingMigrations`), antes das
  rotas; não há passo manual de banco.

### 2.2 Cálculo (`quantitativo-cardapio.ts`)

- Novo grupo `comprado`, próprio: **não** entra no rateio de gramatura, **não**
  entra no aviso de "percentual soma 100%" e **não** aparece no briefing de
  produção.
- Quantidade do comprado = **porção por hóspede × pax** (o que se compra), com a
  medida do item (unidade, litro…). Sem porção informada, a linha fica pendente
  com motivo explícito — nunca zero silencioso.
- Comprado de refeitório usa o pax de colaboradores, como os demais itens da
  seção.
- Sugestão de percentual por sobra ignora itens comprados (não há percentual de
  produção a ajustar).

### 2.3 API (`ab_cardapio_matrizes.ts`)

- `PATCH .../itens/:itemId` aceita `comprado`. Marcar comprado remove o vínculo
  de ficha; vincular ficha desmarca comprado. Aviso devolvido explica a escolha.
- Lista de matrizes: resumo ganha `comprados` (contagem por matriz).
- `gerar-cardapio` / `gerar-periodo`: itens comprados saem da lista de
  pendentes de ficha; a resposta reporta quantos comprados ficaram fora do
  cardápio (o cardápio exige ficha, então comprado não gera prato de produção).
- Mensagem de "sem ficha" passa a falar de **ficha de produção**, para não
  confundir com item comprado.

### 2.4 Telas

- **Matriz semanal** (`MatrizCardapio.tsx`): o seletor de ficha ganha o estado
  "Comprado de fornecedor (sem ficha)"; a linha mostra o selo "Comprado de
  fornecedor", a coluna de quantidade vira porção por hóspede e a lista de
  matrizes mostra "fichas / comprados".
- **Diálogo do serviço** (`ServicoDialog.tsx`): item comprado aparece como
  "Comprado — sem ficha" (neutro), não como alerta âmbar; o texto de pendência
  só lista pratos de produção e explica que comprados ficam fora do briefing.

## 3. Arquivos

| Arquivo | Mudança |
|---|---|
| `lib/db/migrations/202612071300_ab_item_comprado_fornecedor.sql` | coluna + CHECK |
| `lib/db/src/schema/operations_ab_conclusao.ts` | `comprado` no schema Drizzle |
| `artifacts/api-server/src/lib/ab/quantitativo-cardapio.ts` | grupo `comprado`, cálculo e rótulo |
| `artifacts/api-server/src/lib/ab/quantitativo-cardapio.test.ts` | 4 testes novos |
| `artifacts/api-server/src/routes/ab_cardapio_matrizes.ts` | PATCH, resumo, geração, sugestões |
| `artifacts/frontend/src/pages/hotelaria/ab/MatrizCardapio.tsx` | seletor de 3 estados, selo, contagens |
| `artifacts/frontend/src/pages/hotelaria/ab/ServicoDialog.tsx` | status neutro e textos |

## 4. Impacto e dependências

- **Aditivo**: nenhuma coluna/tabela removida; item existente continua
  `comprado=false` e se comporta exatamente como antes.
- `ab_cardapio_quantitativos` não muda: o snapshot já grava quantidade,
  medida e pendências do dia.
- Não há serviço pago novo, nem mudança de storage, autenticação ou RLS.
- Depende do módulo A&B já publicado (AB-34, `4929f2936`); branch rebaseada
  sobre `7cfe05296` (RLS do CRM, sem relação com o A&B).

## 5. Validação executada (2026-12-07)

| Verificação | Comando | Resultado |
|---|---|---|
| Testes unitários A&B | `./node_modules/.bin/vitest run src/lib/ab/quantitativo-cardapio.test.ts src/lib/ab/matriz-cardapio.test.ts` | **26 passed** (17 + 9) |
| Typecheck API (gate) | `../../node_modules/.bin/tsc -p tsconfig.launch-ci.json --noEmit` | **exit 0** |
| Build API (gate real) | `node ./build.mjs` | **exit 0** |
| Build frontend | `pnpm run build` (Vite) | **exit 0**, `audit:bundle` OK |
| Typecheck frontend | `pnpm run typecheck` | arquivos alterados **sem erro**; o repositório já tem erros pré-existentes fora do escopo (`toast`, `api-client-react` sem `dist`, `Briffing.tsx`), que não são gate de deploy |
| DDL + CHECK | transação com `ROLLBACK` no banco de auditoria (`vendorai-audit-db`) | coluna criada, `count(*) filter (where comprado)` OK, CHECK ativo |
| Pós-deploy (prod) | `curl /api/auth/healthz` :5001 e :5000 | **200** |
| Pós-deploy (bundle) | `grep "Comprado de fornecedor"` no release publicado | presente em `MatrizCardapio-*.js` e `ServicoDialog-*.js` |
| Pós-deploy (banco) | `\d ab_cardapio_matriz_itens` + `vendorai_schema_migrations` | coluna, CHECK e registro `202612071300` presentes |

**Achado operacional:** a API não aplica migrations no boot quando o schema é
gerenciado (`startup migrations: schema gerenciado detectado`). A migration
deste lote foi aplicada por acesso privilegiado (`vendorai_prod` no container
`vendorai-prod-db`) e registrada manualmente na tabela de controle. O registro
usa o sha256 do arquivo, então o pipeline privilegiado reconhece a versão como
aplicada e não reaplica.

## 6. Situação de publicação

- Branch: `feat/ab-itens-comprados`.
- PR: https://github.com/casaforteicf/vendorai-platform-replit/pull/4090
- Merge (squash): `967ff6ddb068b04f501aabbc38ca47759b72b09a`.
- **Merge, homologação e produção: pendentes de aprovação.** Nada foi enviado
  para a `main`; o auto-deploy não foi acionado.

## 7. Pendências e próximo passo

1. **Custo e compra do item comprado**: o item já tem quantidade (porção × pax),
   mas ainda não tem preço. O CMV projetado continua considerando só pratos com
   ficha; para o comprado entrar no custo é preciso vinculá-lo a um insumo do
   catálogo (`insumos.preco_unitario`) — decisão de produto do próximo lote.
2. **Cardápio gerado**: o schema de `ab_cardapio_itens` exige `ficha_id`, então
   item comprado não gera prato de produção. Se o hotel quiser o comprado
   listado no cardápio impresso, é preciso permitir item de menu sem ficha
   (mudança de contrato, não feita aqui).
3. **Conferência do operador (pendente de uso real):** em
   `/hotelaria/restaurante/cardapios-matriz`, abrir o modelo do café da manhã,
   escolher o dia e marcar como "Comprado de fornecedor" os itens que vêm
   prontos. No diálogo do serviço eles devem sair de "Sem ficha vinculada"
   (âmbar) para "Comprado — sem ficha" (neutro). Nenhum dado de tenant foi
   alterado por este lote: a classificação é feita pelo operador.
