# AB-20 — Importação da escala A&B (formato unificado)

Atualização: 2026-11-29. Branch: `feat/ab-escala-import-unificado`.
Estado: implementado, testado e **publicado em produção** no tenant AJ Thermas (merge `fa105c370`, deploy `vendorai-api:main-fa105c370`; estado atual da escala: **v6**).

## 1. Objetivo

A planilha real `Escala_AB_Dezembro_Balanceada_Final.xlsx` chegou no formato
**unificado**: uma aba com 33 colaboradores, horários individuais e 35 dias
(01/12 a 04/01), mais as abas de cobertura e extras. O importador existente só
entendia o formato antigo (abas por setor com blocos ALMOÇO/JANTAR), então
importar essa planilha resultava em zero colaboradores.

## 2. O que foi entregue

- `lerPlanilhaEscala` reconhece o formato unificado (`Setor`, `Colaborador`,
  `Cargo`, `Turno`, `Regime`, `Entrada`, intervalos, `Saída` + colunas de dia).
- Mapeamento explícito: `T` = trabalho, `F` = folga, `D` = descanso 12x36
  (convertido em folga), preservando horários individuais e regime.
- Ocupação da aba **Cobertura diária**: Pax noite, Pax manhã e metas por turno.
- Metas por turno vêm da aba **Extras por turno** (`Meta`), não dos ativos da
  cobertura — sem isso o déficit de equipe seria sempre zero. O custo unitário
  (R$ 120) também vem dessa aba.
- Feriados do mês são preservados; tarifas, pares críticos e contatos de extras
  do estado atual são mantidos.
- Formato antigo continua funcionando (testes originais preservados).

## 3. Evidências

Arquivo real importado:

| Métrica | Resultado |
|---|---|
| Colaboradores | 33 |
| Setores | Cozinha 11 · Salão 13 · Confeitaria 7 · Quiosque 2 |
| Dias com cobertura | 35 (01/12 a 04/01) |
| Custo de extras (35 dias) | **R$ 3.120** (igual à soma da planilha) |
| Extras necessários (35 dias) | **26** (igual à planilha; 25 dentro de dezembro = R$ 3.000 na tela) |
| Regras de folga/domingo | **0 problemas** |

Testes:

```
npx vitest run src/lib/escala-xlsx.test.ts
Test Files 1 passed | Tests 8 passed
```

Inclui os 3 testes do formato antigo + 5 do formato unificado (contagens,
horários/regime, metas do dia 01/12 e 06/12, custo/extras, regras).
Build frontend: exit 0.

## 4. Publicação no tenant AJ Thermas

- `PUT /hotelaria/escalas` em produção: **200**, versão **5** (nossa importação).
- Histórico: v4 (`import:escala-dezembro-final`) → **v5** (importação da planilha,
  com cobertura/metas de 13 dias e fechamento de janeiro).
- Em seguida, **outra sessão** aplicou a ocupação da imagem de referência sobre a
  mesma escala: versão **6** (`ajuste:ocupacao-imagem-28-11`, 17:44).
- Reconciliação verificada: **33 colaboradores, 0 escalas de dezembro alteradas**
  pela v6; apenas **9 dias de cobertura** passaram a refletir a ocupação importada.
  A v6 é o estado atual e preserva integralmente a equipe/horários da v5.
- `GET /hotelaria/escalas` confirma v6, 33 colaboradores, 35 dias; dia 01/12 com
  111/112 (ocupação importada), extras do mês 31 e custo R$ 3.720.

## 4.1 Deploy e evidência visual

- Merge `fa105c370ec15b087a36f4164eb322599b523bb1` (PR #3833).
- Backend `vendorai-api:main-fa105c370`, frontend release `fa105c370…`; health 200.
- Bundle `HotelEscalas-local-*.js` contém o parser novo; zero 5xx nos logs.
- Telas verificadas em navegador real (Browserless + token de leitura):
  - `docs/evidencias/escala-ab-dezembro.png` — AJ, 33 colaboradores, **versão 6**,
    dezembro/2026, T/F, 31 extras no mês (R$ 3.720) e pico de 7/dia;
  - `docs/evidencias/matriz-cardapio-aj.png` — matriz de 212 itens em rascunho,
    0/212 fichas vinculadas.

### Catálogo de receitas no AJ

Além da escala, o catálogo dos 37 documentos (04–40) foi registrado no AJ:
**37 criadas, 0 atualizadas, 0 preservadas**, todas com status `pendente` e
`aptaParaCompra=false`. Nenhum ingrediente, peso ou preço foi inventado; a
importação dos PDFs originais preencherá as mesmas fichas por código.

## 5. Pendências

- Validação visual na tela de Escalas (sem credenciais de UI nesta sessão).
- Segunda matriz de cardápio e PDFs das 37 receitas continuam ausentes.
- OCR de imagem segue dependente do serviço de IA oficial.

## 6. Rollback

- A versão 4 permanece em `hotel_escala_versoes`; restaurar pelo histórico da
  tela ou por `PUT` com o estado da v4.
- O código novo só estende o parser; o formato antigo continua coberto por teste.
