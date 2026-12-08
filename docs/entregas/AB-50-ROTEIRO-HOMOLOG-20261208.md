# AB-50 — Roteiro de homologação do Restaurante (A&B)

Atualização: 2026-12-08. **Versão 1.0.**
Estado: **roteiro pronto para execução**. Não executado (depende de autorização).
Base: auditoria AB-48 + índice `AB-RESTAURANTE-PACOTE-20261208.md`.

---

## 1. Pré-requisitos de schema

A homologação está com o A&B **vazio** e faltam duas dependências:

| Dependência | Origem | Por que |
|---|---|---|
| `hotel_stock_location_balances` (+ `hotel_stock_locations`, `hotel_stock_transfer_ledger`) | `lib/db/migrations/20261030_hotel_01_stock_locations.sql` | base física do estoque usada por sync (AB-42), baixa de requisição e recebimento |
| `ab_cotacao_fornecedor_itens` | `lib/db/migrations/202612081000_ab_cotacao_fornecedor_itens.sql` | comparativo e adjudicação por item (AB-43) |

Antes de aplicar, **conferir** no banco de homolog:

```sql
select table_name from information_schema.tables
 where table_schema='public'
   and table_name in ('hotel_stock_location_balances','ab_cotacao_fornecedor_itens');
-- esperado hoje: 0 linhas
```

Aplicar apenas em `vendorai_homolog` (container `vendorai-homolog-db`).
**Nunca** em produção.

---

## 2. Dados controlados (via interface, não por SQL)

Criar um tenant de teste ou usar um tenant de homolog já existente. Na ordem:

1. **Restaurante → Ingredientes**: 2 insumos — `Arroz` (g) e `Frango` (g), com preço unitário.
2. **Estoque → Posições**: 1 posição `Almoxarifado` (se não houver).
3. **Estoque → produtos**: criar `ARROZ T1 5kg` (saco) e `FRANGO resfriado` (kg).
4. **Restaurante → Mapeamento produto/insumo**: ligar
   - `ARROZ T1 5kg` → `Arroz`, fator `50000` (1 saco = 50 kg);
   - `FRANGO resfriado` → `Frango` (unidade métrica, fator vazio).
5. **Restaurante → Fichas técnicas**: criar `Arroz branco` (rendimento 50 porções)
   com 60 g de Arroz por porção; `Frango grelhado` com 200 g de Frango e fator de
   correção 1,2.
6. **Restaurante → Ocupação**: 120 hóspedes em uma data futura conhecida.
7. **Restaurante → Cardápios**: cardápio `Almoço` naquela data, com os dois
   pratos, 1 porção/hóspede.
8. **Restaurante → Previsão de demanda**: confirmar 120 adultos equivalentes para
   Almoço na data.

---

## 3. Cenários e resultado esperado

| # | Ação | Esperado |
|---|---|---|
| 1 | Abrir `/hotelaria/restaurante` | menu com **Operação do dia**, **Briefing do dia**, **Equipe** |
| 2 | Abrir **Operação do dia** (calendário) | data semeada aparece com o cardápio |
| 3 | Marcar 2 datas → **Revisar seleção** | checkboxes por refeição; desmarcar uma refeição a remove da compra |
| 4 | Em **Revisar datas e serviços**, conferir tabela | Arroz ≈ 120 × 60 g = **7.200 g**; Frango ≈ 120 × 200 × 1,2 = **28.800 g**; "a comprar" desconta estoque |
| 5 | **Revisar ordem sugerida** | ordem `sugerida` criada; mensagem com N insumos; nada aprovado |
| 6 | Repetir o clique | ordem **reaproveitada**, sem duplicar |
| 7 | **Compras → Gerar pelo cardápio** sem cardápio no período | erro **"Cálculo pendente · faltam cardápio e previsão"** |
| 8 | **Estoque → Política de reposição**: ponto de pedido acima do saldo | salva; **Compras → Gerar pelo estoque mínimo** sugere o insumo |
| 9 | **Cotações**: registrar preço dos 2 insumos em 2 fornecedores | comparativo marca o menor por item |
| 10 | **Adjudicar itens** | 1 ordem sugerida por fornecedor; repetir não duplica |
| 11 | **Imprimir selecionadas** | PDF só com as ocorrências marcadas |
| 12 | Receber mercadoria contra a ordem | baixa da OC; **Consumo** e `ab_historico_consumo` registram o dia |
| 13 | Trocar de tenant | dados e seleção do anterior não aparecem |

---

## 4. Evidência a registrar

Para cada cenário: tenant usado, data, valores obtidos, print ou JSON da resposta,
e a versão (commit/imagem) testada. O briefing exige isso no PR (§5.3).

```bash
git rev-parse feat/ab-46-impressao-lote    # commit que contém AB-41..AB-49
```

---

## 5. O que **não** fazer

- Não aplicar nada em produção.
- Não reaproveitar dados reais do AJ para validar número — o briefing manda usar
  dados controlados e registrar a configuração usada.
- Não concluir "está funcionando" com base em tela vazia: homolog vazio só prova
  estado vazio, que é outro critério (§ "Tenant recém-configurado").
