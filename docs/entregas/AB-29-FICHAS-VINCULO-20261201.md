# AB-29 — Fichas pendentes e vínculo dos cardápios

Atualização: 2026-12-01. Estado: **dados aplicados em produção**.

## 1. Fichas criadas

- 274 pratos distintos nas seis matrizes.
- 273 fichas novas + 1 já existente = **313 fichas** no tenant.
- Todas as novas: `status=pendente`, categoria `importado_cardapio`, rendimento 1,
  **sem insumos** (nenhum ingrediente inventado).
- Observação gravada: “Ficha pendente gerada do cardápio importado; ingredientes
  a preencher.”

## 2. Vínculo

| Matriz | Itens | Vinculados |
|---|---:|---:|
| Almoço Hóspedes | 139 | 139 |
| Jantar Hóspedes | 155 | 155 |
| Refeitório Diurno | 56 | 56 |
| Refeitório Noturno | 28 | 28 |
| Temático 11h | 33 | 33 |
| Temático 17h | 33 | 33 |
| **Total** | **444** | **444** |

## 3. Teste de geração

`POST /ab/cardapios/matrizes/:id/gerar-cardapio` com a matriz de almoço em
2026-12-10:

- HTTP **201**;
- **18 itens** no cardápio (fichas únicas do dia);
- **0 pendentes**;
- cardápio removido em seguida (DELETE 204) para não poluir a operação.

## 4. Smoke test das telas

7 telas A&B abertas, sem erro de console/pageerror:

Dashboard, Ocupação, Demanda, Matriz semanal, Cardápios, Fichas, Planejamento
mensal. Contagem de botões visíveis: 14, 23, 14, 15, 13, 643, 19.

## 5. Pendências

- Fichas estão **sem ingredientes**: geração de cardápio funciona, compras ainda
  não.
- Refeitório diurno/noturno continua em um único serviço na operação.
- Cardápios datados da semana ainda não foram gerados em lote.
