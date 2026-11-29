# HOTEL-ESCALAS-12 — escala final de dezembro e semana parcial

Data: 2026-11-29. Base: `main` `15334d1c3`.

## Regra da última semana parcial

A planilha final de dezembro traz 12 pessoas trabalhando nos dias 29–31/12
(cobertura de fim de ano) e o ciclo 5 (01/12–04/01) fechado com 5 dias de
trabalho. A regra de **2 folgas por semana** passou a valer apenas para
**semanas completas**; a semana parcial final não bloqueia o salvamento
(a geração continua distribuindo folgas proporcionais quando solicitada).
A validação (frontend e servidor) segue exigindo 2 folgas/semana completa,
domingo de folga e cobertura diária.

## Escala final importada

- 33 colaboradores: Cozinha 11, Salão 13, Quiosque 2, Confeitaria 7;
  29 em 5x2 integral, 2 em 5x2 parcial, 2 em 12x36.
- Folgas da planilha (T trabalho, F folga, D descanso 12x36 convertido em F).
- 4 semanas completas: todas com ≥2 folgas e domingo de folga; 12x36 fora.
- Cobertura: 18 a 29 pessoas/dia; **31/12 com 29 trabalhando**.
- `problemasEscala`: **0**; importação como **v4**.

## Ocupação

- **01–05/12**: previsão da imagem enviada (TOTAL = PAX + CHD):
  111, 47, 0, 109, 209.
- **06–31/12**: Pax noite da aba “Cobertura diária” da planilha.
- **Pax manhã** = Pax noite do dia anterior (regra da própria planilha):
  01/12 = 112 (30/11 da imagem); 02–06 = 111, 47, 0, 109, 209;
  demais = Pax do dia anterior da planilha.
- Metas recalculadas pela matriz do sistema.
- Feriado 25/12 marcado (Natal); tarifas 120 mantidas (editáveis em Parâmetros).

## Validação

- `vitest` frontend: **19/19**; API (regras): **6/6**.
- `vite build` / `tsc` / `esbuild`: exit 0.
- Estado final: 0 pendências; cobertura 18–29; dia 31 = 29.

## Publicação

Merge na `main` + auto-deploy da Contabo; importação da v4 na sequência.

## Pendências

- Confirmar RH/CCT (a própria planilha indica “simulação gerencial”).
- Tarifas/feriados/pares/banco de extras: preencher em Parâmetros.
- A importação XLSX do app cobre o layout antigo (4 abas); este layout
  “Escala única” foi importado por script (avaliar suporte no importador).
