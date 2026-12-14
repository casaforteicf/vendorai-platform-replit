# AB-57 — Consolidação do fluxo de compras A&B

**Versão:** 2026-12-14  
**Estado:** implementado sem validação  
**Branch:** `fix/hotelaria-restaurante-nav`  
**Commit no PR:** `d8fa0111bd4f446bfc86b00f2f0b0a34613df05c`  
**PR relacionado:** [#4167](https://github.com/casaforteicf/vendorai-platform-replit/pull/4167) (aberto em rascunho)  
**Produção:** não alterada

## Objetivo e escopo

Reduzir caminhos de compra duplicados no módulo A&B, ligar o planejamento à cotação antes da ordem de compra, respeitar os serviços ativos do hotel e bloquear a aprovação de pedidos sem dados mínimos de operação e custo.

## Implementado

- Calendário: removido o segundo modal de cotação e mantida uma única entrada para revisar a seleção.
- Revisão: os serviços e nomes vêm da configuração do tenant, inclusive refeitório noturno; a seleção preserva exatamente os pares data/serviço e exclusões de insumos.
- Cotação: revisão calcula faltas, permite excluir insumos, exige fornecedor ativo e cadastro de insumos válido, e encaminha para comparação de propostas. A ordem segue após adjudicação.
- Planejamento do período: removidos a escrita em massa de hóspedes e os caminhos de cotação/compra direta. A página consulta as necessidades e encaminha para a revisão comum.
- Planejamento mensal: removidas ordens e compras unitárias diretas; os dias e itens incluídos seguem para a mesma revisão/cotação.
- Navegação: “Necessidades do período” passou para Compras.
- Aprovação: interface e API exigem fornecedor, data prevista, itens e custo positivo em cada item.

## Arquivos

- `artifacts/frontend/src/pages/hotelaria/RestaurantModulesNav.tsx`
- `artifacts/frontend/src/pages/hotelaria/ab/AbPlanejamento.tsx`
- `artifacts/frontend/src/pages/hotelaria/ab/Calendario.tsx`
- `artifacts/frontend/src/pages/hotelaria/ab/OrdensCompra.tsx`
- `artifacts/frontend/src/pages/hotelaria/ab/PlanejamentoMensal.tsx`
- `artifacts/frontend/src/pages/hotelaria/ab/RevisaoSelecao.tsx`
- `artifacts/api-server/src/routes/ab_ordens_compra.ts`

## Validação e publicação

- `git diff --check`: aprovado.
- Typecheck, build e validação em homologação: pendentes; não foram executados.
- Não foram alterados pedidos ou saldos já existentes.
- Commit enviado ao PR #4167; sem merge ou publicação.
- Consulta somente leitura ao operador da Contabo em 2026-12-14: `releaseStatus`, lote `AB-57` → `LOT_NOT_REGISTERED`, `BUILD=BLOCKED`, `PRODUCTION=untouched`.
- O operador exige grant OAuth específico para lote/ação e manifesto de release registrado. Não há evidência de grant nem manifesto para este lote; produção deve permanecer intocada até build e homologação no fluxo oficial.

## Próximos passos

1. Fazer typecheck e build isolados na Contabo após registrar o manifesto/grant do lote.
2. Corrigir falhas que aparecerem e repetir a validação no mesmo SHA.
3. Homologar os fluxos: planejamento → revisão → cotação → adjudicação → ordem → aprovação → recebimento.
4. Atualizar o PR #4167 com o SHA validado; só então seguir os gates de merge/publicação aprovados.
5. Fazer uma varredura funcional do restante do módulo (permissões por destino, estados vazios e funções ainda sem backend), registrando cada item com evidência da tela/API.
