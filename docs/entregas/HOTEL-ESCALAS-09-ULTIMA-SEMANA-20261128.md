# HOTEL-ESCALAS-09 — última semana do mês na geração e validação

Data: 2026-11-28. Base: `main` `b4042720b`.

## Problema

O gerador e a validação consideravam apenas as **semanas completas**
(`Math.floor(dias/7)`). Em dezembro (31 dias), os dias 29–31 ficavam com todos
trabalhando e sem folgas — a última semana “não era feita”. Em novembro, 29–30
idem.

## Solução

- A **última semana parcial** passou a receber folgas proporcionais aos dias:
  `round(diasRestantes × folgasPorSemana / 7)`.
  - 3 dias (dez/2026): 1 folga por colaborador;
  - 2 dias (nov/2026): 1 folga;
  - 6 dias: 2 folgas; 1 dia: 0.
  - 5x2 parcial usa 3/7.
- As folgas da última semana são **distribuídas entre os dias** (rotação por
  colaborador), preservando cobertura: ninguém fica sem trabalhar.
- A **validação** e o **bloqueio de salvar** passam a checar também a última
  semana, com a mensagem `últimos N dias com X folga(s) (mínimo Y)`.
- `12x36` continua fora dessas regras.

## Arquivos

- `artifacts/frontend/src/lib/escala-ab.ts`
- `artifacts/frontend/src/lib/escala-ab.test.ts`
- `docs/entregas/HOTEL-ESCALAS-09-ULTIMA-SEMANA-20261128.md`

## Validação (2026-11-28)

- `vitest` (escala + xlsx + impressão): **16/16**.
- `vite build`: exit 0.
- `tsc` do frontend: sem erros nos arquivos alterados.
- API inalterada; `tsc launch-ci` + `esbuild`: exit 0.
- Estado real (30 pessoas):
  - **dezembro** gerado: 0 pendências; **1 folga por pessoa em 29–31**;
    **20 pessoas trabalhando no dia 31**; cobertura mínima 19/dia.
  - **novembro** gerado: 1 folga por pessoa em 29–30; cobertura mínima 15/dia.

## Publicação

Merge na `main` dispara o auto-deploy da Contabo.

## Observação

A regra de “2 folgas” vale para semanas completas. Na última semana parcial a
quantidade é proporcional para não derrubar a cobertura (2 folgas em 3 dias
deixaria só 1 dia trabalhado por pessoa).
