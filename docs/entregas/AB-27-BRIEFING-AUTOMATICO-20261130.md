# AB-27 — Ocupação gera café, almoço e jantar automaticamente

Atualização: 2026-11-30. Branch: `feat/ab-briefing-automatico`.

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

## 5. Observação sobre a importação anterior

As 8 linhas importadas na tela genérica como “Briffing/ocupação” ficaram com
serviço `outro`. Para o padrão automático, reimporte a mesma imagem/PDF em
**Ocupação → Importar ocupação (imagem/PDF)**: ela grava hóspedes/UH e dispara
café, almoço e jantar. A tela genérica continua para briefing de um serviço
específico.
