# HOTEL-ESCALAS-11 — aba Parâmetros

Data: 2026-11-28. Base: `main` `0b880c20`.

## Objetivo

Centralizar os parâmetros operacionais da escala em uma aba própria, sem
alterar algoritmo, setores ou regras.

## O que entrou

- Nova aba **Parâmetros** com:
  - **Tarifas** de dia útil, fim de semana e feriado + **custo base** e botão
    “aplicar custo base às 3 tarifas”.
  - **Feriados do mês**: grade com os dias do período; clicar marca/desmarca.
    O dia marcado passa a usar a tarifa de feriado (`tipoTarifa`).
  - **Pares críticos**: edição movida da Validação para cá.
  - **Banco de extras**: cadastro movido da aba Extras para cá.
- Aba **Extras** ficou só com a tabela de reforços por dia (gaps de cobertura).
- Aba **Validação** ficou só com pendências, avisos, tabela e histórico, com
  nota de onde configurar os pares críticos.
- Nenhuma mudança de schema/API; `rates`, `cost`, `holidays`, `criticalPairs`
  e `extraPeople` já faziam parte do estado.

## Arquivos

- `artifacts/frontend/src/pages/hotelaria/HotelEscalas.tsx`
- `artifacts/frontend/src/lib/escala-ab.test.ts`
- `docs/entregas/HOTEL-ESCALAS-11-PARAMETROS-20261128.md`

## Validação (2026-11-28)

- `vitest` (escala + xlsx + impressão): **19/19** (inclui tarifa de feriado).
- `vite build`: exit 0.
- `tsc` do frontend: sem erros nos arquivos alterados.
- API inalterada; `tsc launch-ci` + `esbuild`: exit 0.

## Publicação

Merge na `main` dispara o auto-deploy da Contabo.
