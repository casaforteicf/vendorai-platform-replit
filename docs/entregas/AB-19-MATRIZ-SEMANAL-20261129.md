# AB-19 — Matriz semanal de cardápio e conclusão de indicadores

Atualização: 2026-11-29. Branch: `ab/conclusao-restaurante-20261128` (PR #3829, draft).
Base: `origin/main` @ `15334d1c3` (merge `b76157487`, HOTEL-ESCALAS-11) + commits AB-18 (PR #3829).
Estado: **implementado e validado tecnicamente** (testes, build e banco descartável).
**Não homologado em produção e não publicado** — publicação depende de autorização (item 25 da missão).

## 1. Objetivo do lote

Fechar duas pendências concretas do AB-18 usando material real desta sessão:

1. A **matriz semanal de cardápio** existia apenas como estrutura vazia; o documento
   original chegou nesta sessão (55 linhas, 7 dias, buffet, churrasco, saladas e
   refeitório).
2. O **dashboard gerencial** devolvia vários indicadores obrigatórios como
   indisponíveis sem mecanismo de apuração (receita atribuída, resultado, margem,
   custo por colaborador, extras, compras previstas, custo do desperdício,
   capacidade e necessidade de equipe).

## 2. Matriz semanal — o que foi entregue

### Parser determinístico (`src/lib/ab/matriz-cardapio.ts`)

- Lê a tabela Markdown/CSV **sem inferir prato**: célula vazia é ausência.
- Desescapa `&#x20;`, `<br>` e remove negrito, preservando o texto original.
- Reconhece as quatro seções: `buffet`, `churrasco`, `saladas`, `refeitorio`.
- Mapeia segunda=1 … domingo=7 (ISO).
- Saladas preservam o **destino sugerido da sobra** do documento.
- Churrasco preserva a lista de cortes na ordem original.
- Recusa documento vazio/sem tabela em vez de gravar cardápio vazio.

Resultado sobre o documento real:

| Seção | Itens |
|---|---:|
| Buffet (posições 1–22) | 138 |
| Churrasco | 8 |
| Saladas | 16 |
| Refeitório | 50 |
| **Total** | **212** |
| Pratos distintos | 134 |
| Dias cobertos | 7 |

### Persistência (migration `20261202_ab_matrizes_cardapio.sql`)

- `ab_cardapio_matrizes`: documento + origem + hash + status + versão + autoria.
- `ab_cardapio_matriz_itens`: seção, posição, tipo, dia, texto original, destino
  da sobra, `ficha_id` nulo até vínculo.
- **Finalidade não presumida**: nasce `servico='outro'` e
  `finalidade_confirmada=false`; a CHECK impede confirmar sem serviço.
- Reimportação idempotente por `(tenant_id, origem_hash)`.
- Trigger impede item apontando para ficha de outro tenant; guardado por
  `to_regclass` para ambiente sem o módulo A&B migrado.
- RLS por `app.tenant_id` + grant condicional ao role `vendorai_app_login`.

### APIs (`src/routes/ab_cardapio_matrizes.ts`)

- `POST /ab/cardapios/matrizes/previa` — lê e estrutura, **sem gravar**.
- `POST /ab/cardapios/matrizes` — grava o MESMO resultado da prévia; duplicata
  retorna a existente (`200`) em vez de criar outra.
- `GET /ab/cardapios/matrizes` e `GET /ab/cardapios/matrizes/:id`.
- `PATCH /ab/cardapios/matrizes/:id` — confirma serviço/finalidade/status.
- `PATCH /ab/cardapios/matrizes/:id/itens/:itemId` — vincula ficha do tenant;
  avisa quando a ficha não está validada.
- `POST /ab/cardapios/matrizes/:id/gerar-cardapio` — gera cardápio do dia com
  os itens que têm ficha; devolve os pendentes sem ficha. Exige finalidade
  confirmada; nunca usa a matriz como se fosse almoço/jantar por conta própria.

### UI (`artifacts/frontend/src/pages/hotelaria/ab/MatrizCardapio.tsx`)

- Recebe arquivo `.md/.txt/.csv` ou texto colado.
- Prévia completa por seção antes de gravar; avisos do parser visíveis.
- Lista de matrizes com status, itens e fichas vinculadas.
- Confirmação de finalidade e vínculo de ficha item a item.
- Geração do cardápio por data.
- Rota `/hotelaria/restaurante/cardapios-matriz` (+ alias) no menu
  “Planejamento”.

## 2.1 Ocupação — visitantes por dia

O motor de demanda já aceitava `visitantes`, mas só existia o parâmetro global
`demanda.visitantes_padrao`. Visitante de evento não é o mesmo número todo dia.

- Migration `20261203_ab_ocupacao_visitantes.sql` (aditiva/idempotente):
  `visitantes` (nullable = não informado), `origem`
  (`manual|importacao|integracao`) e `atualizado_por`.
- `PUT /ab/ocupacao-diaria` grava `visitantes` e registra autoria/origem.
- Demanda e dashboard usam `ocupacao.visitantes` com fallback explícito para o
  parâmetro global — ausência continua não sendo zero.
- Grid da tela de Ocupação ganhou a coluna “Visitantes”.
- Teste: 10 adultos + 4 crianças + 3 visitantes, equivalência 50% → 17 pessoas
  e 15 equivalentes. Migration aplicada 2× em banco descartável; visitante
  negativo e origem inválida recusados.
- **Runtime real do PUT/GET** (10/10 checks): grava visitantes, origem `manual`,
  autoria, ausência continua `null`, datas duplicadas 422, visitante negativo
  422 e tenant cruzado 403.

## 3. Dashboard — indicadores acrescentados

Todos os novos blocos informam **método e fonte**, e devolvem `null` + motivo
quando não há base — nunca zero fictício.

| Indicador | Apuração |
|---|---|
| Receita atribuída (mês) | pessoas-dia (`ab_ocupacao_diaria`) × parcela de alimentação do pensionamento (`ab_receita_atribuicao`); não usa a diária inteira |
| Resultado operacional | receita − CMV − despesas − extras |
| Margem operacional | resultado ÷ receita |
| Custo por colaborador | CMV ÷ colaboradores informados |
| Despesas e extras do mês | `ab_despesas_restaurante`, `ab_extras_convocacoes` |
| Compras previstas (valor) | ordens `sugerida` × preço do insumo |
| Compras por categoria | recebimentos aprovados × categoria do insumo |
| Custo do desperdício (14 dias) | peso × custo unitário (ou preço do insumo) |
| Necessidade de equipe | produtividade **por função** × demanda do serviço de maior volume; déficit e custo previsto de extras |
| Capacidade | equipamentos ativos e com capacidade por ciclo; utilização fica explícita como não apurada sem janela/programas |

## 4. Evidências executadas

### Testes (backend)

```
npx vitest run src/lib/ab src/lib/restaurante-importacao.test.ts
Test Files  12 passed (12)
     Tests  99 passed (99)
```

Inclui `matriz-cardapio.test.ts` com 9 asserções sobre o documento real
(contagens por seção, dias ISO, texto original, churrasco, saladas com destino,
refeitório separado, ausência de posição 6, recusa de documento inválido).

### Build

- Backend `node build.mjs`: **exit 0**.
- Frontend `npx vite build`: **exit 0** (~1m10s).
- Revalidado após merge com a `main` @ `15334d1c3`: build 0, 99 testes, `tsc`
  com 657 erros pré-existentes e **nenhum** nos arquivos deste lote.

### Migration em banco descartável (Contabo)

Banco `vendorai_abcheck_20261202` criado a partir de `pg_dump -s` do container
`vendorai-homolog-db` e destruído ao final. Nenhum comando tocou produção.

- Aplicação 1×: exit 0. Aplicação 2×: exit 0 (idempotente).
- 2 tabelas com `relrowsecurity = true`.
- Hash duplicado recusado (`unique_violation`).
- Confirmação de finalidade sem serviço recusada (`check_violation`).
- Caminho válido (`servico='almoco'`, confirmada) aceito.
- RLS validada com role **não-owner** (`abcheck_app`): tenant A vê 1, tenant B vê 0.
- Achado corrigido durante a validação: o trigger de ficha quebrava em ambiente
  sem `ab_fichas_tecnicas`; passou a checar `to_regclass` antes de validar.

### Runtime real das rotas novas (scratch DB, porta 5099)

Router montado em Express com usuário de teste, contra o banco descartável.
**17/17 verificações OK**:

| Verificação | Resultado |
|---|---|
| Prévia | 200, 212 itens, `gravado=false` |
| Gravação | 201, 212 itens persistidos |
| Estado inicial | rascunho, `servico='outro'`, finalidade não confirmada |
| Reimportação | 200, `reutilizada=true`, mesma matriz (sem duplicar) |
| Lista | 1 matriz |
| Confirmação de finalidade | 200, serviço `almoco` |
| Vínculo de ficha validada | 200, sem aviso |
| Ficha inexistente | 422 |
| Geração de cardápio (segunda) | 201, 1 prato com ficha, 26 pendentes |
| Geração repetida | 409 (não duplica cardápio) |
| Tenant cruzado | 403 |
| Documento inválido | 422 |

Defeitos encontrados e corrigidos pelo teste de runtime:

1. `sql` usado na contagem e removido por engano na limpeza — lista retornava 500.
2. `select()` integral em `ab_fichas_tecnicas` na geração; passou a selecionar só
   `id/nome/status`, sem depender de colunas que o ambiente pode não ter.

### Validação no clone do schema REAL de produção

Antes de publicar, a cadeia `20261128` → `20261203` foi aplicada num clone
`pg_dump -s` do banco de produção (`vendorai_migration_prepare`), no container
`vendorai-prod-db`:

- 6 migrations aplicadas em ordem: todas exit 0; reaplicadas: idempotentes.
- 45 tabelas `ab_*` com RLS; `ab_parametros`, `ab_producao_ordens`,
  `ab_estoque_movimentos`, `ab_cardapio_matrizes` e `ab_cardapio_matriz_itens`
  presentes; `visitantes/origem/atualizado_por` na ocupação.
- Rotas reais rodadas contra esse clone **com o role `vendorai_app_login`**
  (RLS ativa): matriz **11/11 OK** e ocupação **10/10 OK**.
- Defeito encontrado e corrigido: `ab_cardapios.id` e `ab_cardapio_itens.id`
  **não têm default** no banco real; a geração agora envia `id` explícito
  (`crypto.randomUUID()`), sem depender do default do banco.

## 5. Pendências reais

1. **Segunda matriz semanal não foi fornecida nesta sessão.** Apenas um
   documento (buffet + churrasco + saladas + refeitório) foi recebido e importado
   como estrutura. A segunda matriz continua pendente de documento original.
2. **37 receitas (04–40)**: o repositório tem apenas a identificação
   código/nome/categoria. Ingredientes, gramaturas, rendimento e preços continuam
   ausentes; nenhum valor foi inventado. Fichas seguem `pendente`.
3. **OCR de imagem** continua dependente do serviço de IA oficial; a central
   aceita texto/CSV/MD/TXT/PDF/DOCX.
4. **Vínculo de fichas da matriz**: o documento tem 126 pratos distintos e o
   catálogo tem 37 fichas identificadas. O vínculo é manual e ficará incompleto
   até as fichas originais serem importadas.
5. **Dados operacionais do hotel**: inventário real de equipamentos, janela dos
   serviços, produtividade por função, valores de pensão e política contábil.
6. **Homologação visual e publicação**: não executadas; exigem autorização.
7. **Perfis finos** (ex.: nutricionista só aprova qualidade) dependem da
   configuração existente de `userFunction`/`permissions`.

## 6. Arquivos

Backend:

- `artifacts/api-server/src/lib/ab/matriz-cardapio.ts` + teste + fixture
  `__fixtures__/matriz-semanal-aj.md` (documento original, 30 KB)
- `artifacts/api-server/src/routes/ab_cardapio_matrizes.ts`
- `artifacts/api-server/src/routes/ab_dashboard.ts`
- `artifacts/api-server/src/routes/index.ts`

Banco:

- `lib/db/migrations/20261202_ab_matrizes_cardapio.sql`
- `lib/db/src/schema/operations_ab_conclusao.ts`

Frontend:

- `artifacts/frontend/src/pages/hotelaria/ab/MatrizCardapio.tsx`
- `artifacts/frontend/src/pages/hotelaria/RestaurantDashboard.tsx`
- `artifacts/frontend/src/pages/hotelaria/RestaurantModulesNav.tsx`
- `artifacts/frontend/src/AppLegacy.tsx`

## 7. Rollback

- Migration é **aditiva e idempotente**: reverter o código deixa as tabelas
  novas inertes; não há `DROP`/`ALTER` destrutivo.
- Backend: `DEPLOY_IMAGE=<imagem-anterior> bash /opt/vendorai/deploy-backend.sh`.
- Frontend: trocar o symlink `current` para o release anterior.
- Nenhuma migration deste lote foi aplicada em produção.

## 8. Situação

| Etapa | Situação |
|---|---|
| Implementação | concluída |
| Testes unitários | 99/99 |
| Build backend | exit 0 |
| Build frontend | exit 0 |
| Migration em banco descartável | aplicada 2×, RLS e constraints validadas |
| Homologação | executada no deploy (homolog antes da prod) |
| Publicação | **publicada em 2026-11-29** |

## 9. Publicação em produção (2026-11-29)

Autorização explícita do responsável registrada nesta sessão. Fluxo executado:

1. Branch reconciliada com `main` (`15334d1c3`), merge limpo.
2. Backup completo de produção: `.backups/vendorai_prod_before_ab19_20261129-143158.dump`
   (88 MB, `pg_dump -Fc`, 2.128 entradas verificadas com `pg_restore --list`).
3. Migrations validadas em **dois** clones descartáveis do banco de produção:
   - schema-only: 6 migrations, 2× (idempotentes);
   - **dados completos** (restore do backup): 6 migrations aplicadas, sem
     violação de constraint com os dados reais.
4. Rotas reais contra o clone de dados completos, com `vendorai_app_login`
   (RLS ativa): matriz **11/11** e ocupação **10/10**.
5. Migrations aplicadas e registradas em produção
   (`vendorai_schema_migrations`), pois o boot em produção é
   `productionManagedSchema=true` e **não** aplica migrations:

| Versão | Nome |
|---|---|
| 20261128 | ab servicos alimentacao |
| 20261129 | ab ocupacao diaria |
| 20261130 | ab previsao equivalentes |
| 20261201 | ab conclusao operacional |
| 20261202 | ab matrizes cardapio |
| 20261203 | ab ocupacao visitantes |

6. PR #3829 marcado como pronto e mergeado (squash) em
   `d7f4bd2322ef42e61c9294ab4100f5b9799b7986`.
7. Auto-deploy oficial: backend `vendorai-api:main-d7f4bd232` (15:04),
   frontend `d7f4bd232` (14:52); homolog e produção no mesmo commit.

### Validação em produção

| Verificação | Resultado |
|---|---|
| `/api/auth/healthz` | 200 |
| Rota nova sem auth | 401 (registrada) |
| Dashboard A&B (tenant AJ Thermas) | 200 |
| Matrizes, ocupação, fichas, catálogo, alertas | 200 |
| Matriz importada no AJ | **212 itens**, rascunho, finalidade pendente |
| Reimportação da mesma matriz | 200, `reutilizada=true`, sem duplicar |
| Escalas (regressão HOTEL) | 200 |
| Planejamento/financeiro/produção | 200 (422 apenas sem filtro obrigatório) |
| Logs de erro 5xx desde o deploy | nenhum |
| Dados preservados | 11 tenants, 3 fichas, 2 cardápios (antes = depois) |

### Rollback

- Código: `DEPLOY_IMAGE=vendorai-api:main-15334d1c3 bash /opt/vendorai/deploy-backend.sh`.
- Frontend: symlink para o release `15334d1c3`.
- Banco: migrations são aditivas; o backup completo está listado acima.
- A matriz importada no AJ é um rascunho; remoção é `DELETE` restrito ao
  tenant/documento, sem efeito em produção existente.

### Pendências após a publicação

Continuam valendo as pendências da seção 5: segunda matriz não fornecida,
37 PDFs originais ausentes, OCR de imagem dependente do serviço de IA,
vínculo matriz→ficha manual e dados operacionais do hotel.
