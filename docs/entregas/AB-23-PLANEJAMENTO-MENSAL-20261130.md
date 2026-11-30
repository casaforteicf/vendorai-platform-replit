# AB-23 — Planejamento mensal: previsão, briefing, cardápio semanal e compras

Atualização: 2026-11-30. Branch: `feat/ab-planejamento-mensal`. Estado: **publicado** (merge `95864525c`).

## 1. Objetivo

Fechar o ciclo mensal pedido pela operação:

1. informar os **hóspedes previstos do mês**;
2. distribuir por dia e gerar **briefings**;
3. repetir o **cardápio semanal** (o cardápio é semanal, não duas matrizes);
4. calcular **compras** cruzando receita × hóspedes e descontando estoque e
   pedidos em aberto, com rateio por dia/semana.

## 2. Previsão mensal

- Migration `20261204`: `previsao_adultos`, `previsao_criancas`, `previsao_uh`
  em `ab_ocupacao_diaria`, **separados** da presença real.
- `POST /ab/planejamento/previsao-mensal`: recebe total do mês e distribui com
  peso maior em sexta/sábado/domingo (fator configurável). Soma exata pelo
  método do maior resto.
- A previsão nunca sobrescreve presença real; `sobrescrever=false` preserva
  previsão já existente.
- Demanda e dashboard usam presença real quando existe; senão, a previsão.

## 3. Briefings e cardápio

- `POST /ab/planejamento/briefings-periodo`: gera previsão por serviço a partir
  da ocupação/previsão e dos parâmetros de adesão; serviço sem adesão fica
  pendente (sem número inventado).
- `POST /ab/cardapios/matrizes/:id/gerar-periodo`: repete a matriz semanal em
  todos os dias do período, usando o dia da semana correspondente. Dias já
  existentes são preservados (ou recriados se rascunho e `sobrescrever=true`).
- **A segunda matriz deixa de ser necessária**: a mesma matriz semanal é
  repetida; alterações na matriz valem para as próximas gerações.

## 4. Compras do mês

`GET /ab/planejamento/compras-mensal?mes=AAAA-MM`

```
necessidade = Σ (quantidade_por_porção × porções_por_pax × base_produção × fator)
compra      = max(0, necessidade + segurança − estoque − pedidos_em_aberto)
```

- `base_produção` = adultos equivalentes do briefing (ou pessoas).
- Estoque soma todas as posições (`ab_estoque_insumos`).
- Pedidos em aberto = aprovados/pendentes/parciais − recebido.
- Embalagem e mínimo de compra arredondam para cima.
- Devolve média diária e quantidade por semana.
- Insumo sem vínculo no catálogo não entra em ordem de compra; fica sinalizado.

## 5. Tela

`/hotelaria/restaurante/planejamento-mensal`:
previsão do mês → gerar briefings → gerar cardápios (matriz) → calcular compras.

## 6. Evidências

- Testes de distribuição: **8/8** (soma exata, peso de fim de semana, UH
  opcional, fevereiro bissexto, semana segunda–domingo, mês/fator inválidos).
- Migration aplicada **2×** em clone de schema de produção: idempotente, 3
  colunas presentes.
- Build backend/frontend: 0.
- Validação em produção registrada na sequência.

## 6.1 Runtime (banco descartável, schema de produção)

Cadeia completa com 100 adultos + 20 crianças previstos, adesão 100% e
equivalência infantil 50%, ficha de arroz 50 g/porção, estoque 1.000 g:

| Etapa | Resultado |
|---|---|
| Briefing do almoço | 1 criado, 120 pessoas, 110 equivalentes |
| Necessidade | **5.500 g** (50 g × 110) |
| Estoque | 1.000 g |
| Segurança 10% | 550 g |
| **Compra** | **5.050 g** |
| Média diária | 5.500 g |
| Previsão de janeiro | 31 dias, soma exata 310 adultos |

**8/8 verificações OK.** Banco descartável removido ao final.

## 6.2 Produção

- Backend/frontend `main-95864525c`; health 200.
- `GET /ab/planejamento/compras-mensal` no AJ: 200 com aviso correto
  (“nenhum cardápio com previsão”), sem inventar número.
- Tela: `docs/evidencias/planejamento-mensal.png`.
- A segunda matriz **não é necessária**: a mesma matriz semanal é repetida
  pelo endpoint de período.

## 7. Pendências

- Parametrizar adesão/equivalência por serviço; sem isso o briefing fica
  pendente de propósito.
- Cadastrar/vincular insumos ao catálogo para as compras virarem ordem.
- Estoque inicial real por posição.
