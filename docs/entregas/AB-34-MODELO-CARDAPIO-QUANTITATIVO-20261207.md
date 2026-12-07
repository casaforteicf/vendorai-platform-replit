# AB-34 — Cardápio semanal como modelo fixo, quantitativo do dia e ajuste pela sobra

Atualização: 2026-12-07. Estado: **validado tecnicamente** (tsc, build, testes e
migration aplicada em banco de teste). **Não homologado e não publicado.**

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

## 6. O que falta (pendências reais)

1. **Aplicar a migration** em homologação e, depois de homologado, em produção
   (`lib/db/migrations/202612071200_...sql`). Sem ela a API nova falha nas
   colunas inexistentes.
2. **Teste de API com dados reais** em homologação: abrir uma matriz, definir
   percentuais, gerar um período, pesar sobras de dois dias e conferir a
   sugestão. Não executado nesta sessão.
3. **Homologação visual** da tela nova (card 4) em navegador.
4. **Merge/deploy**: não realizados. Aguardam promoção pelo processo normal.

## 7. Divergências e riscos encontrados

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
