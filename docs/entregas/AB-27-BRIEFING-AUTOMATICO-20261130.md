# AB-27 — Ocupação gera café, almoço e jantar automaticamente

Atualização: 2026-11-30. Branch: `feat/ab-briefing-automatico`. Estado: **publicado** (`8701b6e9a` + correções `23a1471c5`, `c21b45c26`, `b8fedffd9`).

## 1. Padrão operacional

Ao salvar/importar a ocupação do dia, o sistema gera o briefing dos três
serviços principais:

| Serviço | Pessoas consideradas |
|---|---|
| Café da manhã | hóspedes presentes (adultos + crianças) |
| Almoço | hóspedes + **day use** + **passantes** |
| Jantar | hóspedes + **jantar extra** + **passantes** |

- A adesão configurada em Parâmetros é respeitada.
- Sem adesão configurada, o padrão é **100%** e a observação do briefing
  registra isso; o parâmetro oficial não é alterado.
- A margem de segurança configurada (padrão 5%) é aplicada.
- Briefing existente **não é sobrescrito** sem `sobrescrever`.

## 2. Campos novos na ocupação

Migration `20261205`: `day_use`, `passantes`, `jantar_extra` (nullable = não
informado). Aparecem na grade de Ocupação e na prévia do importador de
ocupação (imagem/PDF).

## 3. Geração automática

- `salvar ocupação` e `confirmar importação de ocupação` chamam
  `gerarBriefingsPadrao`.
- Retorno inclui `briefings: { criados, preservados, semDados, porServico }`.
- Não há escrita se o dia não tiver hóspedes nem previsão.

## 4. Teste de runtime

Ocupação: 100 adultos + 20 crianças, day use 5, passantes 3, jantar extra 7.

| Serviço | Base | Com margem 5% |
|---|---:|---:|
| Café | 120 | **126** |
| Almoço | 128 | **134** |
| Jantar | 130 | **137** |

Segunda execução: 0 criados, **3 preservados**. Banco descartável removido.
Migration aplicada 2× em clone (idempotente, 3 colunas).

## 4.1 Aplicação em produção (AJ)

As 8 datas importadas (30/11 a 07/12) foram gravadas na ocupação diária
(adultos = total informado; crianças não informadas) e geraram **24 briefings**
(café/almoço/jantar × 8):

| Data | Café | Almoço | Jantar |
|---|---:|---:|---:|
| 30/11 | 121 | 121 | 121 |
| 01/12 | 119 | 119 | 119 |
| 02/12 | 51 | 51 | 51 |
| 03/12 | 0 | 0 | 0 |
| 04/12 | 116 | 116 | 116 |
| 05/12 | 157 | 157 | 157 |
| 06/12 | 165 | 165 | 165 |
| 07/12 | 111 | 111 | 111 |

Valores iguais porque day use/passantes/jantar extra ainda são zero; ao
preencher esses campos na grade de Ocupação e salvar, os três briefings são
recalculados.

Correções encontradas na validação real:
1. margem de 5% arredondava equivalentes acima das pessoas (constraint) —
   pessoas agora sobem e o equivalente é limitado;
2. briefing antigo (almoço 150) era preservado — importação passou a
   recalcular por padrão (`sobrescreverBriefings=true`);
3. salvar a ocupação manual também recalcula os três briefings por padrão.

Os 8 registros antigos com serviço `outro` permanecem (importação genérica
anterior); podem ser ignorados ou removidos, pois café/almoço/jantar agora
estão corretos.

## 4.2 Refeitório automático (2026-12-01)

O refeitório usa a coluna **Funcionários** da ocupação:

- a geração automática inclui `refeitorio` quando `funcionarios` está preenchido;
- pessoas = funcionários × adesão (padrão 100%) + margem de segurança;
- sem funcionários no dia, o refeitório não é gerado (não vira zero);
- ao preencher Funcionários em **Ocupação** e salvar, café/almoço/jantar/refeitório
  são recalculados.

Teste: 100 adultos + 20 crianças + 30 funcionários → café/almoço/jantar
**126** e refeitório **32**; só 25 funcionários → refeitório **27**.

## 4.3 Navegação sem sobreposição

Os menus do Restaurante eram `<details>` independentes: dois podiam ficar
abertos ao mesmo tempo e cobrir a tela. Agora:

- apenas **um** menu abre por vez;
- fecha ao clicar fora, ao navegar e com **Esc**;
- dropdown com `z-index` alto, rolagem e largura limitada ao mobile.

## 5. Observação sobre a importação anterior

As 8 linhas importadas na tela genérica como “Briffing/ocupação” ficaram com
serviço `outro`. Para o padrão automático, reimporte a mesma imagem/PDF em
**Ocupação → Importar ocupação (imagem/PDF)**: ela grava hóspedes/UH e dispara
café, almoço e jantar. A tela genérica continua para briefing de um serviço
específico.
