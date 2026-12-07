# AB-34 — Cardápio semanal como modelo fixo, quantitativo do dia e ajuste pela sobra

Atualização: 2026-12-07. Estado: **publicado em produção** (`c7503a41`, imagem
`vendorai-api:main-a6c398e4e`, release de frontend `a6c398e4e`). Migration
aplicada no banco de produção e registrada em `vendorai_schema_migrations`
(version `202612071200`).

## 1. Objetivo

O hotel opera um **cardápio fixo semanal que se repete**, com um quantitativo
por dia derivado da ocupação. A matriz já existia no sistema, mas só guardava o
texto do documento: não havia percentual por item, nem o quilo do dia, nem
vínculo entre a sobra pesada e o prato. O operador não tinha como "editar para
atualizar" nem "criar um modelo novo a partir de outro existente".

## 2. Escopo entregue

### 2.1 Modelo (matriz) — percentual e medida por item

- `ab_cardapio_matriz_itens` ganha `porcentagem`, `quantidade_por_pax`,
  `medida`, `dias_producao` e `ativo`.
- **Duas semânticas separadas**, que a planilha mistura na mesma coluna "%":
  - `porcentagem` = fatia do grupo (300 g de proteína divididos entre gado,
    frango, peixe…), soma esperada de 100% por grupo;
  - `quantidade_por_pax` = unidades por hóspede (confeitaria: 0,6 pão de queijo
    por pessoa).
  - CHECK no banco impede preencher as duas na mesma linha.
- `PATCH /ab/cardapios/matrizes/:id/itens/:itemId` aceita os campos novos e
  devolve aviso (não bloqueio) quando o grupo deixa de somar 100%.
- `POST .../duplicar` passa a copiar percentuais, medidas e porções, e aceita o
  **mesmo serviço** da original — é o "criar um modelo novo a partir deste".

### 2.2 Quantitativo do dia (snapshot)

- Tabela nova `ab_cardapio_quantitativos`: uma linha por (item, dia) com pax
  equivalente, gramatura, percentual vigente, quantidade em gramas e pendências.
- `POST .../gerar-periodo` grava o quantitativo de cada dia junto com o cardápio.
  Editar o modelo depois **não** reescreve o que já foi produzido.
- `GET .../quantitativo?data=AAAA-MM-DD` calcula na hora (sem gravar) para a
  tela mostrar o efeito do percentual imediatamente.

### 2.3 Loop da sobra → ajuste de percentual

- `ab_sobras` ganha `matriz_id`, `matriz_item_id`, `secao`, `posicao`: a sobra
  passa a ser pesada **por prato/cuba**, não só por insumo.
- `GET .../sugestoes` cruza quantitativo congelado + sobra pesada + **pax
  realizado** e propõe `% novo`. Regras: mínimo 3 pesagens; descarta sobra maior
  que o produzido; variação limitada a ±30%; desvio < 1 p.p. é ruído.
- `POST .../sugestoes/aplicar` é o único caminho que altera o modelo a partir da
  sobra. **A IA propõe; o operador aplica.**

### 2.4 Tela — navegação por dia (revisão de 2026-12-07)

A tela deixou de listar as seções em abas e passou a abrir **por dia**:
segunda a domingo no topo; ao escolher o dia, aparece o **cardápio completo
daquele dia** (buffet, churrasco, saladas e refeitório juntos) com o quilo
calculado, o percentual editável, a ficha e a pesagem da sobra por prato. O dia
define a data de referência (próxima ocorrência do dia da semana) e é ela que
puxa a ocupação.

### 2.4 Tela

`MatrizCardapio.tsx` ganha o card **4. Quantitativo do dia**: pax, total do dia,
kg por prato, percentual editável (recalcula ao sair do campo), campo de sobra
pesada por prato e o painel de sugestões com evidência e confiança.

## 3. Arquivos

| Arquivo | Mudança |
|---|---|
| `lib/db/migrations/202612071200_ab_cardapio_modelo_quantitativo.sql` | DDL aditiva e idempotente |
| `lib/db/src/schema/operations_ab_conclusao.ts` | colunas do item + tabela `ab_cardapio_quantitativos` |
| `lib/db/src/schema/operations_ab.ts` | vínculo da sobra ao prato |
| `artifacts/api-server/src/lib/ab/quantitativo-cardapio.ts` | cálculo puro do quantitativo |
| `artifacts/api-server/src/lib/ab/sugestao-porcentagem.ts` | regra pura da sugestão |
| `artifacts/api-server/src/lib/ab/parametros.ts` | gramatura de salada e do refeitório |
| `artifacts/api-server/src/routes/ab_cardapio_matrizes.ts` | endpoints, snapshot, duplicar |
| `artifacts/api-server/src/routes/ab_sobras.ts` | sobra por prato |
| `artifacts/frontend/src/pages/hotelaria/ab/MatrizCardapio.tsx` | card 4 + sugestões |

## 4. Correção relacionada

O endpoint `POST .../gerar-periodo` estava **registrado duas vezes** (bloco
idêntico duplicado, 5.234 caracteres), inclusive em `main` — o mesmo padrão de
corrupção por merge que já derrubou o `merge-release-agent`. O bloco duplicado
foi removido; a rota continua única e com o comportamento original.

## 5. Validação executada (evidência)

| Checagem | Comando | Resultado |
|---|---|---|
| Tipos da API | `tsc -p tsconfig.launch-ci.json --noEmit` | **exit 0** |
| Bundle da API | `node ./build.mjs` | **exit 0** (5,6 s) |
| Testes novos | `vitest run quantitativo-cardapio.test.ts sugestao-porcentagem.test.ts` | **20/20** |
| Regressão A&B | `vitest run src/lib/ab` | **123/123** em 16 arquivos |
| Tipos do frontend | `tsc -p tsconfig.json --noEmit` | sem erro em `MatrizCardapio.tsx` (erros pré-existentes em outras telas por `lib/*/dist` não construído) |
| Build do frontend | `vite build` | **exit 0** (58,7 s) |
| Migration | aplicada em banco de teste `mig_check_ab` (container `vendorai-homolog-db`) | **exit 0**, idempotente na 2ª execução |
| Constraint de exclusão | `INSERT` com percentual + porção/pax | rejeitado por `ab_cardapio_matriz_itens_calculo_check` |

O banco de teste foi removido depois (`DROP DATABASE mig_check_ab`). Nada foi
aplicado no banco de homologação nem no de produção.

## 6. Teste de ponta a ponta (espelho do schema de produção)

Banco descartável criado a partir de `pg_dump --schema-only -t 'ab_*'` do banco
de produção, com a API real rodando contra ele:

| Etapa | Resultado |
|---|---|
| Imprevisto da matriz (Markdown) | 28 buffet · 4 churrasco · 2 saladas · 21 refeitório, 7 dias |
| Confirmar serviço/finalidade | 200, matriz `almoco/confirmada` |
| Definir percentual por item | 60%/40% — aviso "somam 60%" e depois silêncio ao fechar 100% |
| Quantitativo do dia | pax 110,25 · proteína 33,08 kg · acompanhamento 16,54 kg · grupo 100% |
| Gerar 15 dias com snapshot | 15 cardápios, 150,49 kg congelados |
| Pesar sobra por prato (3 semanas) | 3 sobras gravadas no mesmo item |
| Sugestão | 60% → **56,79%** (consumo 160,7 g/pessoa = 53,58%), confiança baixa (3 dias) |
| Aplicar e recalcular | modelo 56,79% · prato 18,78 kg · aviso "soma 96,79%" |

O E2E encontrou um bug real: `numeric` volta do driver como **string** e a soma
dos percentuais virava concatenação (`NaN` → `null` no JSON). Corrigido em
`e7cc32d25` com teste de regressão.

## 7. Produção

- Migration aplicada no banco de produção como role dona das tabelas
  (`vendorai_prod`) e registrada em `vendorai_schema_migrations`; a aplicação
  roda com `productionManagedSchema`, ou seja, **não** aplica migrations no boot.
- Imagem `vendorai-api:main-a6c398e4e` no ar em HOMOLOG e PROD (healthcheck 200),
  com rollback preservado nos containers `*-prev-20261207-135153`.
- Frontend `a6c398e4e` publicado; o chunk `MatrizCardapio-local-*.js` contém o
  card "Quantitativo do dia".
- Homologação montada: schema `ab_*` transplantado para `vendorai_homolog` e
  vhost de homolog apontado para a release `a6c398e4e` (backup do nginx em
  `/root/vendorai-homolog.nginx.bak-20261207-140445`; rollback = restaurar e
  `nginx -s reload`).

## 8. Incidente durante o lote (registrado)

Ao encerrar a API de teste, um `pkill -f dist/index.mjs` casou também com os
processos **dentro** dos containers de homologação e produção. Os containers
reiniciaram sozinhos (política de restart) e voltaram saudáveis em ~2 minutos,
com ~90 s de HTTP 502 em `app` e `homolog`. Nenhum dado foi perdido. Regra
adotada a partir daqui: matar processo por **PID/porta**, nunca por padrão de
linha de comando.

## 9. O que falta

1. **Importar os cardápios reais**: o módulo A&B em produção está provisionado e
   **vazio** (0 matrizes, 0 fichas, 0 ocupação). O deploy publica o código; os
   dados do hotel precisam ser importados/colados.
2. **Homologação visual** do card 4 em navegador com dados reais.
3. ~~Homologação do módulo A&B~~ **resolvida neste lote**: schema `ab_*`
   transplantado de produção para `vendorai_homolog` (46 tabelas, incluindo
   `ab_cardapio_quantitativos`), função/trigger de validação recriada e vhost
   `homolog.appvendorai.com` apontado para a release nova. Homolog abre o A&B
   **sem dados** — serve para clicar, não para validar número.
4. ~~Aplicar sugestão isolada quebra os 100% do grupo~~ **resolvido**: ao
   aplicar, os irmãos do grupo absorvem a diferença **proporcionalmente** ao que
   já tinham e o grupo fecha exatamente 100,00% (resíduo de arredondamento no
   maior irmão). Grupo com um prato só não tem como absorver — a API avisa que
   ali o ajuste depende da gramatura. `redistribuirGrupo` em
   `lib/ab/percentual-grupo.ts`, com 8 testes.

## 10. Divergências e riscos encontrados

- A branch em que o trabalho começou (`feat/ab-servicos-refeicao`) estava **179
  commits atrás de `main`** e sem o AB-30 (edição de item). O lote foi portado
  para uma branch nova a partir de `origin/main`, com validação feita nela.
- Existe uma estrutura paralela de modelos (`ab_cardapio_modelos` +
  `ab_cardapio_modelo_itens` + `ab_cardapio_grade`) usada por *Cardápios Modelos*.
  Este lote **não** mexe nela. Consolidação das duas é decisão de produto.
- A sobra de buffet quente perde água; por isso a sugestão trabalha com faixa de
  1 p.p. e teto de ±30%, e não com grama exata.
- Percentual que não fecha 100% **não bloqueia** a edição (o operador está
  montando o modelo); ele aparece como aviso na tela e no retorno da API.

---

# AB-35 — Correções da auditoria da Hotelaria (07/12)

Estado: **validado tecnicamente e publicado** (mesmo lote de deploy do AB-34).

## Fatia 1 — números com unidade explícita (painel do Restaurante)

- O cartão deixou de se chamar "Hóspedes" e passou a **"Pessoas presentes hoje"**,
  com adultos, crianças e UH rotulados e **"não lançado"** quando o campo está
  vazio — antes, campo nulo virava `0` e o número principal ficava ambíguo.
- Novo indicador **"Base de produção (almoço)"**: adultos equivalentes
  (adultos + crianças × equivalência), que é o número que dimensiona a cozinha.
- Estoque com valor 0 e nenhum saldo agora mostra **"Sem saldo apurado"**;
  CMV com valor 0 e percentual nulo mostra **"Sem consumo apurado"** — em vez de
  R$ 0,00 que parecia resultado apurado.
- Nova seção **"Serviços do dia"** no topo: cada refeição com pessoas, base de
  produção, atendimentos previstos e selo de fonte (confirmada/calculada/sem
  ocupação) + contador de pratos sem ficha.

## Fatia 2 — entrada única "Serviços de hoje"

- O primeiro item do menu do Restaurante passou a ser **"Serviços de hoje"**
  (era "Dashboard gerencial"), e a página já abre na seção de serviços do dia.
  A auditoria pedia "Restaurante começa em Serviços do dia".

## Fatia 3 — estado da ordem ≠ estado da comunicação

- Migration `202612071900_ab_ordens_compra_comunicacao.sql`: `ab_ordens_compra`
  ganha `comunicacao_status` (`nao_enviada|enviada|confirmada|falha`),
  `comunicacao_em`, `comunicacao_canal` e `comunicacao_recibo`.
- A lista e o detalhe de Compras mostram **"Comunicação não enviada — registro
  interno"** em âmbar quando não houve despacho, e "Comunicação enviada por
  {canal} em {hora}" quando houver. Aprovar ou marcar "pendente de entrega"
  **não** muda esse estado.
- Escala: o status publicado agora diz **"esta é a versão oficial do período"**;
  aprovada diz "aguardando publicação"; rascunho diz "não vale para a operação".
- Extras: a convocação já avisava "registro interno: não envia convite ao
  colaborador" — mantido.

## Validação

| Checagem | Resultado |
|---|---|
| `tsc -p tsconfig.launch-ci.json --noEmit` | exit 0 |
| `node build.mjs` | exit 0 |
| `tsc -p tsconfig.json` (telas tocadas) | sem erro |
| `vite build` | exit 0 |
| Migration em produção e homologação | aplicada, 4 colunas confirmadas |

## Pendências

- **Integração de despacho** (WhatsApp/e-mail) não existe: o campo fica
  `nao_enviada` até alguém implementar o envio. A tela agora é honesta quanto a
  isso, mas não envia nada.
- Navegação: os seis menus por finalidade continuam no módulo; a entrada
  "Serviços de hoje" foi criada, mas a consolidação em um único menu é uma
  fatia própria.

---

# AB-36 — Diária a partir das 15h e gravação da ocupação (07/12)

## Regra de negócio

A diária só vale **depois das 15h**. O número lançado numa data é de quem
**dorme aquela noite** e alimenta:

| Serviço | Ocupação usada |
|---|---|
| Lanche da tarde, jantar | do próprio dia |
| Café da manhã, lanche da manhã, almoço | do dia anterior (quem dormiu) |
| Refeitório / refeitório noturno | do próprio dia (colaborador não segue a diária) |

Implementado em `lib/ab/ocupacao-servico.ts` (`dataBaseOcupacao`) e aplicado em:

- `services/briefing-automatico.ts` — a previsão de cada serviço agora resolve a
  ocupação pela data-base do serviço (e busca um dia antes da faixa);
- `routes/ab_dashboard.ts` — "Serviços do dia" e demanda por serviço usam a
  ocupação da véspera para café/lanche da manhã/almoço;
- `routes/ab_cardapio_matrizes.ts` — o quantitativo do cardápio segue a mesma
  regra.

6 testes novos cobrindo virada de mês/ano, fuso e classificação dos serviços.

## Gravação da ocupação

- O total da coluna "Total hóspedes presentes" considerava criança vazia como
  "desconhecido" e mostrava `—` mesmo com adultos preenchidos; agora soma o que
  existe.
- Depois de salvar, a tela **recarrega do servidor** e confirma que o que está
  na tela é o que ficou gravado.
- A seção explica a regra das 15h na própria tela.

## Validação

| Checagem | Resultado |
|---|---|
| `vitest src/lib/ab src/services` | 78 arquivos passando; 5 falhas **pré-existentes** e não relacionadas (browser-live-session, instrumentalTrack, vie-news) |
| `tsc -p tsconfig.launch-ci.json --noEmit` | exit 0 |
| `node build.mjs` | exit 0 |
| `vite build` | exit 0 |

---

# AB-37 — Drill-down do serviço e regra das 15h na previsão de demanda (07/12)

## Clicar no serviço abre o serviço

Na tela **Previsão de demanda**, cada célula da tabela (data × serviço) e cada
cartão de resumo agora abrem um painel do serviço com:

- **ocupação do dia** e **pessoas no serviço** (confirmado ou sugestão);
- **cardápio do dia** com os pratos e a ficha de cada um;
- **briefing**: se está confirmado, com quantas pessoas e equivalentes;
- **custo estimado** do serviço (custo por refeição × pessoas), ou "não
  apurado" quando não há base;
- **adição/subtração de hóspedes** (−1 / +1 / digitar e salvar), que grava a
  previsão confirmada daquele serviço naquela data.

## Regra das 15h também na demanda

A previsão de demanda passou a usar a ocupação da **véspera** para café, lanche
da manhã e almoço — antes ela usava o próprio dia em todos os serviços e
mostrava números que não batiam com o briefing.

## Rótulo do resumo

Os cartões somam o **período** (7 dias): o cartão de lanche da manhã mostrando
833 pessoas é a soma dos dias, não um dia. O rótulo agora diz "confirmado(s) no
período" para não parecer demanda diária.

## Validação

| Checagem | Resultado |
|---|---|
| `vitest src/lib/ab` | 132/132 |
| `tsc` API e frontend | exit 0 / sem erro nas telas tocadas |
| `node build.mjs` · `vite build` | exit 0 |

---

# AB-38 — Calendário operacional e pedido de orçamento (07/12)

## Calendário

Nova página `/hotelaria/restaurante/calendario` ("Calendário operacional" no
menu, grupo Planejamento):

- **mês navegável** (anterior/hoje/próximo), com 7 colunas;
- cada dia mostra **quantos serviços estão confirmados** e o total de pessoas;
- **clique no dia** abre o dia com os serviços, o público, a situação do
  briefing (briefing pronto / sugestão / sem dado) e atalhos para Demanda,
  Cardápio e Produção;
- **caixa de seleção** por dia para montar um período.

## Pedido de orçamento (antes da compra)

Com dias selecionados, "Solicitar orçamento do período":

1. calcula a **necessidade do período** (`/planejamento/necessidades`:
   cardápio × ficha × previsão − estoque disponível);
2. lista os itens com quantidade a comprar (todos pré-selecionados);
3. lista os **fornecedores ativos** para convidar;
4. cria a **cotação** (`POST /cotacoes`) com itens e fornecedores.

A tela diz explicitamente que **a ordem de compra não nasce aqui**: ela vem
depois, ao receber as respostas em Cotações e escolher o fornecedor vencedor —
a seleção é que gera a ordem (`/cotacoes/:id/selecionar`).

## Validação

| Checagem | Resultado |
|---|---|
| `tsc -p tsconfig.json` | sem erro em `Calendario.tsx` (restam 2 erros pré-existentes em `AppLegacy` por `lib/api-client-react/dist` não construído) |
| `vite build` | exit 0 |

## Pendências

- O detalhe do dia abre com atalhos para as telas; o briefing de produção em si
  continua sendo gerado pela ocupação + previsões confirmadas (Demanda).
- Receber resposta de orçamento e comparar fornecedores acontece na tela
  **Cotações**; o calendário só origina o pedido.
