# HOTEL-ESCALAS-13 — matriz de metas e mínimos configuráveis

Data: 2026-11-29. Base: `main` `fa105c370`.

## Objetivo

Parametrizar o cálculo de metas (ocupação → meta por grupo) em vez de deixar
a matriz fixa no código, sem alterar o algoritmo de faixas nem a validação.

O importador do formato **“escala única”** já foi entregue no lote **AB-20**
(#3833), com testes usando a planilha real; este lote não o duplica.

## Implementação

- `EscalaState` ganhou `matrix` (4 níveis × 8 grupos) e `minimums` (8 grupos),
  com padrões iguais à matriz anterior.
- `metasDoDia(morning, pax, matrix, minimums)` usa a matriz do estado e aplica
  o mínimo por grupo; o acréscimo acima de 200 Pax continua igual.
- `normalizarEstado` valida a matriz/mínimos (formato inválido volta ao padrão).
- Aba **Parâmetros** ganhou:
  - **Matriz de metas** (4 × 8) com “Recalcular metas” e “Restaurar padrão”.
  - **Mínimos por grupo/dia** com “Zerar mínimos”.
- O importador antigo (4 abas) passa a usar a matriz/mínimos do estado.
- O importador unificado (AB-20) mantém as metas/custo da aba “Extras por
  turno”; a matriz vale para recálculo e para o formato antigo.

## Arquivos

- `artifacts/frontend/src/lib/escala-ab.ts`
- `artifacts/frontend/src/lib/escala-ab.test.ts`
- `artifacts/frontend/src/lib/escala-xlsx.ts`
- `artifacts/frontend/src/pages/hotelaria/HotelEscalas.tsx`
- `docs/entregas/HOTEL-ESCALAS-13-MATRIZ-20261129.md`

## Validação

- `vitest` frontend: **26/26** (inclui os 8 do importador AB-20 e 2 novos da matriz).
- `vite build`: exit 0.
- `tsc` do frontend: sem erros nos arquivos alterados.
- API inalterada; `tsc launch-ci` + `esbuild`: exit 0.

## Publicação (2026-11-29)

- PR **#3837** → merge squash **`32f3e1ae3`**.
- Backend **`32f3e1ae3`** e frontend **`32f3e1ae3`** no ar; release
  `/var/www/vendorai-app/releases/32f3e1ae3…`; `healthz` **200**.
- Bundle do frontend contém “Matriz de metas”, “Mínimos por grupo/dia” e
  “Recalcular metas”.
- Importador unificado **AB-20 (#3833)** já estava em produção; os 8 testes
  usam a planilha real de dezembro.

## Próximo P1

Fluxo de aprovação/publicação (rascunho → aprovado RH → publicado) e alertas de
cobertura.
