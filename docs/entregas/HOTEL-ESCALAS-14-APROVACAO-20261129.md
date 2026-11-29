# HOTEL-ESCALAS-14 — aprovação/publicação e alertas de cobertura

Data: 2026-11-29. Base: `main` `ef63bbf58`.

## Objetivo

Fechar o ciclo de governança da escala (rascunho → aprovado RH → publicado)
e dar visibilidade aos dias com cobertura abaixo da meta.

## Fluxo de aprovação

- Estado ganhou `approval` (`rascunho` | `aprovado` | `publicado`, com `by`,
  `at` e `note`); `estadoInicial` nasce em rascunho; troca de período e
  restauração reabrem.
- **Qualquer salvamento** (PUT) volta para **rascunho** — o cliente não
  consegue gravar um status aprovado no corpo da escala.
- Novo endpoint **`POST /tenants/:tenantId/hotelaria/escalas/aprovacao`**
  (somente admin, mesma regra de escrita da escala):
  - `aprovar`: valida as regras (2 folgas/semana completa, domingo, cobertura)
    e grava `aprovado`;
  - `publicar`: só a partir de `aprovado`;
  - `reabrir`: volta para `rascunho`.
  - Cada ação cria uma **nova versão** no histórico (`saved_by` =
    `aprovacao:<status>:<usuário>`).
- UI: faixa de **Status** com Aprovar/Publicar/Reabrir (admin), autor e data;
  impressão mostra **RASCUNHO — NÃO PUBLICADO / APROVADO / PUBLICADO**.

## Alertas de cobertura

- `alertasCobertura(state)`: resume os dias com extras > 0 (quantidade de dias,
  total de extras e os 3 maiores).
- Aba **Validação** ganhou o bloco **Cobertura**; a aba Extras segue com o
  detalhe por dia/grupo.
- Não bloqueia salvamento/aprovação (extras são plano, não erro de regra).

## Arquivos

- `artifacts/frontend/src/lib/escala-ab.ts`
- `artifacts/frontend/src/lib/escala-ab.test.ts`
- `artifacts/frontend/src/lib/escala-print.ts`
- `artifacts/frontend/src/lib/escala-print.test.ts`
- `artifacts/frontend/src/pages/hotelaria/HotelEscalas.tsx`
- `artifacts/api-server/src/lib/escala-aprovacao.ts` (novo)
- `artifacts/api-server/src/lib/escala-aprovacao.test.ts` (novo)
- `artifacts/api-server/src/routes/hotel_escalas.ts`
- `docs/entregas/HOTEL-ESCALAS-14-APROVACAO-20261129.md`

## Validação

- Frontend: **29/29** testes (escala + xlsx + impressão).
- API: **11/11** (6 regras + 5 transições de aprovação).
- `vite build` 0 · `tsc launch-ci` 0 · `esbuild` 0 · `tsc` frontend sem erros
  nos arquivos alterados.
- Sem migration: aprovação fica no estado JSON e o histórico preserva cada ação.

## Publicação

A executar (merge + auto-deploy da Contabo).

## Próximo

Alertas por setor/turno (mínimo além dos 8 grupos) e painel de pendências.
