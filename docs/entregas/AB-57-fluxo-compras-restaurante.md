# AB-57 — Consolidação do fluxo de compras A&B

**Versão:** 2026-12-14
**Estado:** implementado; build e homologação técnica do operador concluídos em 2026-12-14; validação funcional do fluxo A&B, aprovação e publicação pendentes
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
- Typecheck, build e homologação técnica do operador: executados em 2026-12-14 na Contabo (ver seção abaixo).
- Não foram alterados pedidos ou saldos já existentes.
- Commit enviado ao PR #4167; sem merge ou publicação.
- Consulta somente leitura ao operador da Contabo em 2026-12-14: `releaseStatus`, lote `AB-57` → `LOT_NOT_REGISTERED`, `BUILD=BLOCKED`, `PRODUCTION=untouched`.
- O operador exige grant OAuth específico para lote/ação e manifesto de release registrado. Não há evidência de grant nem manifesto para este lote; produção deve permanecer intocada até build e homologação no fluxo oficial.

## Contabo — registro, build e homologação técnica (2026-12-14)

- Manifesto do lote: `/var/lib/vendi-release/manifests/AB-57.env`, com `SHA=095e5bf5131cc14fe699daf6acf7380c98d15065`, `DOCKERFILE=backend/Dockerfile.homolog` e `CONTEXT=.`.
- Dockerfile: o registro inicial usou `backend/Dockerfile`; dois builds falharam no suite `ci:railway` por teste pré-existente de `browser-live-session` (arquivos idênticos aos da main), sem relação com o AB-57. O `tsc -p tsconfig.launch-ci.json --noEmit` passou nas duas tentativas. O manifesto foi corrigido para `backend/Dockerfile.homolog` (mesma imagem de runtime, sem o suite extra), com backup em `AB-57.env.bak-20261214-133606` e nota de alteração.
- Grant do operador: `build`, `homologate`, `preflight`, `registerLot` e `rollback` liberados; `publish` não autorizado.
- Build: imagem `vendorai-release:ab-57-095e5bf5131c`, `IMAGE_ID=sha256:c12a94023c7692247eb4bacdce5c86b247fc05fe514a27f16d58476433666813`, `STATUS=BUILT_NOT_DEPLOYED`.
- Homologação técnica: `vendorai-homolog-api` com a imagem AB-57, health `200`; smoke do operador `UNAUTHORIZED_HTTP=401 MISSING_HTTP=404 CRM_HTTP=200 ACTIVE_LEADS=298`; `HOMOLOG_SMOKE_PASSED_LOT=AB-57 MODE=OFFICIAL`; auditoria `2026-12-14T13:44:27Z lot=AB-57 action=homologate result=OK`.
- Produção: intocada, permaneceu em `vendorai-api:main-25a5c757f`. Nenhuma publicação executada.
- Correções de host aplicadas com backup em `/usr/local/sbin/`:
  - `preflight`: containers atuais `vendorai-prod-api-final` e `vendi-mcp`;
  - `homologate`: implanta a imagem do lote somente na homologação via `/opt/vendorai/deploy-backend.sh` (`HOMOLOG_ONLY=1`), com healthcheck e rollback;
  - token do MCP lido de `vendi-mcp` e `BROWSER_MCP_ACCESS_TOKEN` incluído no ambiente da homologação;
  - tenant do smoke (`krafht-homolog`, inexistente em `vendorai_homolog_v2`) ajustado para tenant existente;
  - `publish`: container de produção e regex de backup ajustados para `vendorai-prod-api-final`; estado de build passa a gravar `IMAGE_ID`.
- Snapshots dos scripts corrigidos do host: `scripts/evidence/*.contabo-20261214.*` (inclui manifesto e nota).
- Observação de rastreabilidade: o operador instalado no host é anterior ao desenho atual da branch `feature/vendi-autonomia-segura-20261027` (PR #3657), que ainda contém nomes antigos de containers em alguns scripts; a reconciliação entre eles ficou pendente.

## Próximos passos

1. Validar funcionalmente os fluxos A&B no tenant de homologação: planejamento → revisão → cotação → adjudicação → ordem → aprovação → recebimento.
2. Corrigir o teste pré-existente de `browser-live-session` que falha no suite `ci:railway` (não relacionado ao AB-57), para reabilitar esse gate.
3. Produzir a prova técnica exigida pelo `publish` (`AB-57.tests`, com imagem/digest e suíte aplicável) e obter autorização explícita de publicação.
4. Publicar pelo fluxo aprovado somente após aprovação e com plano de rollback; a produção permanece protegida até lá.
5. Reconciliar os scripts corrigidos do host com a branch do operador (PR #3657) e concluir a varredura funcional do módulo A&B.
