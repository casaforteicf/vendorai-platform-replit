# AB-30 — Editar cardápios (hóspedes e funcionários)

Atualização: 2026-12-01. Estado: **publicado** (`9215f24b3`).

## 1. O que foi entregue

- `PATCH /ab/cardapios/matrizes/:id/itens/:itemId` agora aceita `item`, `tipo`,
  `posicao`, `diaSemana` e `fichaId`.
- `POST /ab/cardapios/matrizes/:id/itens` adiciona item.
- `DELETE /ab/cardapios/matrizes/:id/itens/:itemId` remove item.
- UI da matriz: edição inline do prato, botão **Remover** e formulário
  **Adicionar** (dia, posição, tipo, prato).

Vale para hóspedes, refeitório diurno/noturno e temático — todos são matrizes.

## 2. Testes de API

| Ação | Resultado |
|---|---|
| Adicionar “TESTE EDIÇÃO” no refeitório diurno | 201 |
| Editar para “TESTE EDITADO” / tipo “TESTE 2” | 200 |
| Remover | 204 |
| Itens da matriz após remover | 56 (original) |

## 3. Teste de UI

Matriz “Refeitório Diurno” aberta, seção Refeitório: linhas com input editável,
botão Remover e formulário Adicionar presentes; sem erro de página.

## 4. Ingredientes das fichas

Não foram preenchidos automaticamente: os arquivos têm nome do prato e
gramatura, mas **não a composição**. Preencher por inferência seria inventar
ingrediente e quebraria compra/CMV. As 273 fichas seguem pendentes para
receber os ingredientes reais (PDFs das receitas ou lista por prato).
