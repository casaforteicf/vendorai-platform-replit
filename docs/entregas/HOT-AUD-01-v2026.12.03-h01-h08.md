# HOT-AUD-01 — Correção dos achados H01–H08 da auditoria da Hotelaria

| Campo | Valor |
|---|---|
| Identificador | HOT-AUD-01 |
| Nome | Correção das falhas confirmadas na auditoria da Hotelaria (03/12/2026) |
| Versão | 1.0 |
| Data de atualização | 2026-12-03 |
| Estado | **Validado tecnicamente** (build + testes). Migration **não aplicada**; sem homologação nem deploy. |
| Branch | `feat/hotelaria-auditoria-h01-h08` (a partir de `32dc7f4ab`) |
| Commit | `b57e9d8ba` (correções) + `cf867afd5`/`b14404be6` (registro) + `5f044e8e9` (merge da `main`) |
| PR | [#4016](https://github.com/casaforteicf/vendorai-platform-replit/pull/4016) (base `main`; inclui merge da `main` e os commits da branch de origem) |
| Base | HEAD `32dc7f4ab` da branch `feat/ab-servicos-refeicao`, sem arrastar as 277 alterações não commitadas dessa branch |

## Objetivo

Corrigir as 8 falhas confirmadas na matriz `Matriz_Auditoria_Hotelaria.html`
(H01–H05 P1, H06–H08 P2), com teste de regressão para cada uma, sem tocar nas
alterações pendentes de outros lotes.

## Escopo autorizado

- Corrigir H01–H08 no código de produto.
- Criar testes de regressão.
- Rodar as validações pertinentes (build, testes, checagem de tipos).
- Registrar o lote.
- **Fora de escopo:** integrar despacho real de WhatsApp/e-mail às ordens de
  compra (H03), executar cenários contra base isolada, aplicar migration em
  qualquer ambiente, abrir PR, homologar ou publicar.

## Entregas por achado

| ID | Situação | O que mudou | Teste de regressão |
|---|---|---|---|
| H01 | Corrigido | `hotel-dashboard-dados.ts` classifica cada consulta como `ok` / `indisponivel` (HTTP, rede, JSON inválido, resposta nula). O painel mostra o motivo por fonte, preserva as fontes válidas e oferece "Tentar novamente". Zero legítimo (200 vazio) continua sendo `0`. | `hotel-dashboard-dados.test.ts` (401/403/500/503, rede, JSON inválido, nulo, vazio válido) e `HotelDashboard.test.tsx` |
| H02 | Corrigido | "ocupado(s) hoje" foi substituído por dois indicadores: `estadas em check-in` (`checked_in` com entrada ≤ hoje < saída) e `reservas previstas` (`reserved` com saída futura). A unidade (estada, não pessoa) está escrita no card. | `hotel-dashboard-dados.test.ts` (check-in, saída, cancelada, virada do dia) e `HotelDashboard.test.tsx` |
| H03 | Corrigido por rotulagem (decisão registrada) | O botão passou a ser **"Marcar como pendente de entrega"** e o painel informa que a ação é alteração manual de status: não envia WhatsApp/e-mail; o despacho com recibo fica em Cotações (`hotel_quote_dispatch`). | `OrdensCompra.test.tsx` |
| H04 | Corrigido | Convocação rotulada como **"Registrar convocação"**; a tela e a resposta da API (`comunicacao: { enviada: false, ... }`) deixam explícito que é registro interno, sem convite ao colaborador. | `Escalas.test.tsx` |
| H05 | Corrigido | Novo `lib/tenant-key.ts`: correspondência exata sem diferenciar maiúsculas por UUID, slug, subdomínio ou código (`VAI-…`) e segunda etapa pela forma canônica (sem separadores). Chave inexistente → 404; duas linhas com a mesma forma → **409 `tenant_ambiguous`** (nunca escolhe tenant no escuro). | `tenant-key.test.ts` e `browser-agent-mcp-contract.test.ts` |
| H06 | Corrigido | `RestaurantModulesNav` resolve caminho/alias **exato antes** do prefixo e, entre prefixos, vence o mais específico; breadcrumb e `aria-current` usam um único item atual. `HotelSectorNav` ganhou `aria-current="page"`. | `hotelaria-navegacao.test.tsx` |
| H07 | Corrigido | O atalho aponta para `/hotelaria/hospedagem#nova-reserva`; a recepção rola até o formulário, move o foco ao primeiro campo e tem `id`/`aria-labelledby`. | `HotelDashboard.test.tsx` |
| H08 | Corrigido no controle e na API; índice pendente | Botões de status (compra) e de convocação bloqueiam durante a requisição e ignoram clique repetido. A API devolve a convocação existente (`criado: false`) em vez de duplicar. Migration `20261207_ab_extras_convocacoes_idempotencia.sql` cria índice único parcial — **não aplicada**. | `OrdensCompra.test.tsx`, `Escalas.test.tsx` |

## Arquivos alterados

Backend:

- `artifacts/api-server/src/lib/tenant-key.ts` (novo) e `tenant-key.test.ts` (novo)
- `artifacts/api-server/src/routes/browser_agent_mcp.ts`
- `artifacts/api-server/src/routes/ab_extras.ts`
- `artifacts/api-server/src/__tests__/browser-agent-mcp-contract.test.ts` (contrato atualizado: a asserção de `allowWrite` já estava desatualizada em relação ao HEAD)
- `lib/db/migrations/20261207_ab_extras_convocacoes_idempotencia.sql` (novo, não aplicado)

Frontend:

- `artifacts/frontend/src/pages/hotelaria/HotelDashboard.tsx`
- `artifacts/frontend/src/pages/hotelaria/hotel-dashboard-dados.ts` (novo) + teste (novo)
- `artifacts/frontend/src/pages/hotelaria/HotelDashboard.test.tsx` (novo)
- `artifacts/frontend/src/pages/hotelaria/RestaurantModulesNav.tsx`
- `artifacts/frontend/src/pages/hotelaria/HotelSectorNav.tsx`
- `artifacts/frontend/src/pages/hotelaria/HotelRecepcao.tsx`
- `artifacts/frontend/src/pages/hotelaria/hotelaria-navegacao.test.tsx` (novo)
- `artifacts/frontend/src/pages/hotelaria/ab/OrdensCompra.tsx` + teste (novo)
- `artifacts/frontend/src/pages/hotelaria/ab/Escalas.tsx` + teste (novo)

## Validação executada

Ambiente: worktree limpo em `/root/wt-hotel` (HEAD `32dc7f4ab` + este lote),
`pnpm install --no-frozen-lockfile`, Node/pnpm locais. Lockfile revertido após
o install (sem alteração commitada).

| Checagem | Comando | Resultado |
|---|---|---|
| Build da API (gate real, esbuild) | `node ./build.mjs` em `artifacts/api-server` | **EXIT 0** |
| Testes da API (A&B + MCP) | `vitest run "src/__tests__/ab-" src/lib/tenant-key.test.ts src/__tests__/browser-agent-mcp-contract.test.ts` | **65/65** em 7 arquivos |
| Testes frontend (hotelaria + A&B) | `vitest run src/pages/hotelaria src/lib/ab` | **110/110** em 14 arquivos |
| Testes frontend (suíte completa) | `vitest run` | **1009/1010**; único erro é timeout pré-existente em `src/pages/arch/conceptClientBriefTemplates.test.ts` (não tocado pelo lote) |
| Tipos da API | `tsc -p tsconfig.launch-ci.json --noEmit` | **Vermelho no HEAD e depois**: 657 erros, mesmo conjunto de arquivos antes/depois, **0 nos arquivos do lote**. Causa: duas cópias de `drizzle-orm` (`pg@8.20.0` e `pg@8.23.1`) instaladas pelo lockfile atual. |
| Tipos do frontend | `tsc -p tsconfig.json --noEmit` | 1002 erros pré-existentes no HEAD; **0 nos arquivos do lote** (a única ocorrência era do teste novo e foi corrigida) |

Evidência: saídas dos comandos acima registradas em
`docs/evidencias/hotelaria-auditoria-20261203/`.

### Validação em banco real (04/12/2026)

Executada no host dos containers, somente com `SELECT` no banco de produção.

- **Banco correto identificado:** a API de produção usa o container
  `vendorai-prod-db`, database `vendorai_migration_prepare` (valor do
  `APP_DATABASE_URL` de `vendorai-prod-api-final`). O database `vendorai_prod`
  não tem tabelas de aplicação. A consulta anterior do relatório, feita no
  projeto Supabase, não é a fonte da API.
- **Tenant do AJ Thermas Iraí:** `slug=aj-termas-irai-dnxi`,
  `subdomain_slug=aj-termas-irai2`, `tenant_code=VAI-000050`,
  `id=25632d04-dfba-4d51-a43a-554426b12096`.
- **H05 reclassificado:** as chaves testadas na auditoria (`ajirai`,
  `AJHOTEL`) não existem nesse cadastro — o 404 estava correto. O que faltava
  era robustez de comparação, coberta pelo novo resolvedor. Consulta real
  confirma resolução por UUID, slug (maiúsculas/minúsculas), subdomínio, código
  e forma canônica; `AJ HOTEL` e `ajirai` continuam sem match.
- **Correção do relatório de auditoria:** o banco da API tem **45 tabelas
  `ab_` e 41 `hotel_`** no schema `public`, não zero. A afirmação anterior veio
  de consulta ao Supabase.
- **Duplicidade:** `ab_extras_convocacoes` tem 0 linhas; não há convocação
  `prevista` duplicada, então o índice único pode ser criado sem conflito.
  O tenant AJ tem 1 conexão em `browser_agent_connections`.
- **Migration validada em banco descartável (PostgreSQL 17):** o DDL foi
  aplicado e o índice criado; duas sessões concorrentes inserindo a mesma chave
  resultaram em **1 linha** e uma violação de unicidade. Serviço diferente,
  serviço nulo e transição para `confirmada` foram exercitados.

Detalhe em `docs/evidencias/hotelaria-auditoria-20261203/validacao-banco-real.txt`.

### Limite declarado da validação de tipos

O `tsc` da API estava vermelho na base deste lote por duplicidade de
`drizzle-orm` (duas cópias com `pg@8.20.0` e `pg@8.23.1`). A `main` **já**
corrigiu isso em `dbe4993a2` (#3942, `pnpm.overrides pg=8.23.1`); a branch
estava apenas desatualizada. Depois de integrar a `main` (commit `5f044e8e9`),
o `tsc` da API passou com **0 erros** e o build de produção do frontend (Vite)
completou — então o gate está verde de verdade, não só "sem erros nos arquivos
tocados". A prova anterior por comparação de conjunto de erros fica como
histórico da branch isolada.

No frontend, boa parte dos erros de `tsc` é `TS6305` (libs `dist` não
construídas) — o fluxo `tsc --build` esbarra em um teste pré-existente de
`lib/vendor-brain` (`TS2790` em `arqdor-concept-adapter.test.ts`). O build de
produção do frontend (Vite) não usa esse gate.

## Impacto e dependências

- **H02**: os indicadores do painel mudam de nome e de semântica (estada em
  check-in ≠ reserva prevista). Nenhum outro módulo consome esses números.
- **H03/H04**: apenas rótulos e textos; nenhum contrato de API mudou.
- **H04/H08**: a resposta de `POST /ab/extras/convocacoes` ganhou
  `criado` e `comunicacao` (campos aditivos; a tela trata ausência).
- **H05**: a resolução de chave do Browser MCP aceita mais formas e passa a
  devolver 409 para ambiguidade. O cliente MCP que hoje trata só 404 deve ser
  conferido na integração.
- **H08**: o índice único parcial depende de migration aplicada para conter
  concorrência real; sem ele a API ainda evita a duplicação sequencial, mas
  duas transações simultâneas podem inserir duas linhas.
- **H06**: rotas legadas (`/hotelaria/ab/...`, `/hotelaria/recepcao`) seguem
  cobertas por alias; nenhum link salvo quebra.

## Pendências reais

1. Aplicar `20261207_ab_extras_convocacoes_idempotencia.sql` no banco da API
   durante a promoção. Homologação não tem a tabela `ab_extras_convocacoes`
   (nenhum tenant de hotelaria), então não há onde aplicar antes da produção.
   Produção segue imutável até a promoção. Responsável: dono do lote.
2. ~~Teste de concorrência em base isolada~~ — **feito em 04/12/2026** em banco
   descartável PostgreSQL 17 (ver evidência). Falta apenas repetir com a API
   real depois do deploy.
3. ~~Validar as chaves reais do tenant~~ — **feito**: `aj-termas-irai-dnxi`,
   `aj-termas-irai2`, `VAI-000050`; as chaves da auditoria não existiam. Falta
   confirmar em runtime que a conexão listada pelo MCP é a do AJ (1 conexão
   cadastrada no tenant).
4. Integrar despacho real de compras (H03) com fila e recibo — decisão de
   produto pendente; por ora a ação está rotulada como manual.
5. Rodar cenários ponta a ponta com provedores simulados (WhatsApp/e-mail,
   reserva → check-in → ocupação) e com perfis de QA autorizados.
6. Corrigir a dívida de `drizzle-orm` duplicado que mantém o `tsc` global
   vermelho (lote de infraestrutura separado).
7. Atualizar a matriz `Matriz_Auditoria_Hotelaria.html` com o novo status dos
   registros H01–H08 depois da homologação.

## Situação de merge/deploy

- Branch `feat/hotelaria-auditoria-h01-h08` publicada no origin.
- PR [#4016](https://github.com/casaforteicf/vendorai-platform-replit/pull/4016)
  aberto contra `main`. Como a branch nasceu de `32dc7f4ab` (HEAD de
  `feat/ab-servicos-refeicao`), o PR carrega também os 5 commits já existentes
  daquele lote (`5daaae254`, `1488dc12e`, `78df40904`, `2ed03635d`, `32dc7f4ab`);
  só `b57e9d8ba` e `cf867afd5` são deste lote.
- **Sem homologação, sem deploy e sem merge.** Nada foi aplicado em produção e
  nenhuma migration foi executada.
