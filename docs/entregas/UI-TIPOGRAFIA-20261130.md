# UI-TIPOGRAFIA — escala fluida, piso de legibilidade e responsividade (2026-11-30)

- **Lote:** UI-TIPOGRAFIA
- **Versão:** v1 (publicada)
- **Data:** 2026-11-30
- **Solicitante:** Marcos Reisdorfer ("fontes e layout/UX: entender medidas e disposição; às vezes parece
  pequeno, às vezes bom; revisar todas as telas e otimizar para todo tipo de dispositivo")

## Objetivo

Eliminar a inconsistência de tamanho de texto entre telas/dispositivos, com um piso de legibilidade
global e uma escala fluida, sem reescrever 2.800+ call sites.

## Diagnóstico (medido, não estimado)

Auditoria em produção (`app.appvendorai.com`, sessão `tenant_admin` somente leitura), 10 rotas × 4 viewports
(1920×1080, 1366×768, 768×1024, 390×844), contando todo elemento com texto próprio:

| Tela | antes (1920) | antes (390) | depois (1920) | depois (390) |
|---|---|---|---|---|
| Dashboard | 49% < 12px | **85%** | 0% | 0% |
| Leads | 47% | 65% | 0% | 0% |
| Negócios | 33% | 73% | 0% | 0% |
| Central de Trabalho | 19% | 20% | 1% | 1% |
| Conversas | 58% | 67% | 0% | 0% |
| Agenda | 49% | 72% | 0% | 0% |
| Empresas | 8% | 18% | 0% | 0% |
| Usuários | 30% | 74% | 0% | 0% |
| Configurações | 63% | 72% | 0% | 2% |
| Propostas | 0% | 36% | 0% | 0% |

Histograma agregado (desktop): 10px = 32%, 11px = 12%, 12px = 15%, 14px = 36% → **hoje o mínimo é 12px
e o corpo vai a 15,5px**. Overflow horizontal da página: 0 em todas as combinações (antes e depois).
Menor alvo de toque: era 2–13px em ações de linha/só-ícone → agora ≥ 28px (40px em toque).

Causas raiz e evidências estão em `docs/design/TIPOGRAFIA-E-LAYOUT-20261130.md` §1.

## O que mudou

1. `artifacts/frontend/src/responsive-type-scale.css` (novo, importado por último em `main.tsx`):
   tokens fluidos `--vendor-type-caption/label/compact/body/title`, remapeamento de
   `text-[9px]/[10px]/[11px]/text-xs/text-sm`, tabelas, títulos e alvos de toque.
2. `artifacts/frontend/src/mobile-floating-controls.css`: base rem do mobile 14px → **15px**
   (13,5 → **14,5** abaixo de 380px).
3. `artifacts/frontend/src/leads-table-fix.css`: removido o `table-layout: fixed` + `overflow-x: clip` +
   cabeçalhos de 9–9,5px (e os `font-size: 0` + `::after` de abreviação). A tabela agora usa largura
   mínima de 1180px com rolagem horizontal dentro do card — sem colisão de colunas e com rótulos inteiros.
4. Componentes com CSS próprio (Configurações: `.settings-home-card__*`, `.settings-summary-row`,
   `.settings-side-card__title`, `.settings-recommendation-row`, `.settings-review-panel`) passam a usar os
   tokens — eram os últimos focos de 9,7–11,2px.
5. Largura útil de conteúdo: `1440px` → `1560px` a partir de 1800px de viewport; medida de linha de texto
   corrido limitada a `68ch`.

## Escopo autorizado

Tipografia e responsividade globais. **Sem** mudança de regra de negócio, API, banco ou fluxo. Nenhum
conteúdo foi escondido: onde não cabe, a tabela rola na horizontal.

## Testes / checks (resultado e evidência)

- `pnpm run build` (Vite, `artifacts/frontend`): **EXIT 0** (`✓ built`), `audit:bundle` OK nos limites
  críticos (AppLegacy 53,92 kB/80 kB, ArqWorkspace 100,95 kB/150 kB, ConceptPlanner 286,32 kB/350 kB).
- `node ./scripts/audit-ui-integrity.mjs`: gate **já bloqueado na `main` intocada** com os mesmos números
  (`httpContractHighs 192/170`, `visibleErrorHighs 65/56`, `formButtonHighs 8/0`) — sem regressão deste lote.
- Auditoria de tipografia/layout pós-build (4 viewports × 10 rotas): **0 rotas com problema**
  (critério: < 3% de texto < 12px e 0px de overflow horizontal).
- Verificação visual (navegador headless, build novo, dados de produção): Negócios 1920/1366,
  Leads 1366, Dashboard 390, Configurações 1920, Central de Trabalho 1366.
  Evidências: `docs/entregas/assets/ui-tipografia/` (`antes-*`, `depois-*`, `compare-*`).

## Publicação

- PR: [#3861](https://github.com/casaforteicf/vendorai-platform-replit/pull/3861) (merge squash)
- Commit na `main`: `a3851f887433de076d0078928dcd85ba05ac098b`
- Deploy automático do frontend (Contabo): release `f3d232cd174d525761ee9055066e627f9075a711`
  em `/var/www/vendorai-app/current` (30/11/2026 ~14:15 -03), com `vendor-type-caption` presente no CSS publicado.
- Reauditoria **em produção** (`https://app.appvendorai.com`, sessão `tenant_admin` logada, 10 rotas ×
  4 viewports): **0 rotas com problema** — pior caso 2% de texto < 12px (Configurações no mobile),
  0px de overflow horizontal. Evidências: `prod-negocios-1920.png`, `prod-leads-1366.png`.

## Impacto e dependências

- Só frontend. Aumento de ~1–2px no texto e de ~8% na altura de cards/linhas: algumas listas passam a
  rolar um pouco mais. Não há quebra de contrato nem mudança de dados.
- Telas com CSS próprio fora do `.vendor-page-canvas` herdam a base rem do mobile (mais confortável),
  mas não os tokens — mapeadas no §4 do documento de design.

## Situação

| Estado | Situação |
|---|---|
| planejado | sim |
| implementado | sim |
| validado tecnicamente | sim (build + auditoria em 4 viewports + verificação visual) |
| homologado | não se aplica (frontend, sem endpoint novo) |
| aprovado | pendente de confirmação visual do solicitante |
| publicado | **sim** — release `f3d232cd1` em `app.appvendorai.com` (30/11/2026 14:15 -03) |

## Próximo passo

- Se o solicitante quiser densidade ainda maior em telas grandes, o caminho é aumentar
  `--vendor-type-body` (1 linha) — não voltar a px fixo.
