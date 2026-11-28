# HOTEL-ESCALAS-10 — validação no servidor, avisos e robustez

Data: 2026-11-28. Base: `main` `c28127d5e`.

## Objetivo

Fechar as brechas apontadas na auditoria:

1. **Validação das regras no servidor** (não só no navegador).
2. Texto correto ao trocar de período (as folgas são **geradas**, não mantidas).
3. **Aviso de setor sem colaboradores** (Cozinha/Salão P) sem bloquear.
4. **Aviso na impressão** e confirmação quando a escala tem pendências.
5. Gerar a **base de dezembro** como versão ativa, já com as regras.

## Implementação

- `artifacts/api-server/src/lib/escala-regras.ts`: espelho das regras do
  frontend (2 folgas/semana completa, última semana proporcional, 1 domingo,
  cobertura diária; 12x36 fora). A rota `PUT /hotelaria/escalas` retorna **422**
  com `pendencias` quando a escala viola as regras — vale para API, importação
  e qualquer cliente.
- `escala-ab.ts`: `avisosEscala()` lista setores sem colaboradores (não bloqueia).
- `HotelEscalas.tsx`: aba Validação mostra **Pendências** (bloqueiam) e
  **Avisos**; diálogo de troca de período corrigido; impressão pede confirmação
  quando há alertas.
- `escala-print.ts`: faixa vermelha no topo da impressão quando recebe alertas.
- Testes: regras no servidor (vitest do API) e avisos/impressão no frontend.

## Arquivos

- `artifacts/api-server/src/lib/escala-regras.ts` (novo)
- `artifacts/api-server/src/lib/escala-regras.test.ts` (novo)
- `artifacts/api-server/src/routes/hotel_escalas.ts`
- `artifacts/frontend/src/lib/escala-ab.ts`
- `artifacts/frontend/src/lib/escala-ab.test.ts`
- `artifacts/frontend/src/lib/escala-print.ts`
- `artifacts/frontend/src/lib/escala-print.test.ts`
- `artifacts/frontend/src/pages/hotelaria/HotelEscalas.tsx`
- `docs/entregas/HOTEL-ESCALAS-10-ROBUSTEZ-20261128.md`

## Validação (2026-11-28)

- A executar (frontend 18 testes + API 6 testes + builds).

## Publicação

Merge na `main` dispara o auto-deploy da Contabo (backend + frontend).

## Pendências de dados (seguem)

- Cozinha de novembro (12 pessoas) e definição do Salão P.
- Tarifas/feriados reais, pares críticos e banco de extras.
- Ocupação de dezembro (base gerada com ocupação zerada para preencher).
