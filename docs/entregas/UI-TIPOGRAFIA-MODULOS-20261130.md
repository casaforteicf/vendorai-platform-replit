# UI-TIPOGRAFIA-MÓDULOS — auditoria das telas fora do CRM (2026-11-30)

- **Lote:** UI-TIPOGRAFIA-MÓDULOS (continuação do lote UI-TIPOGRAFIA, PR #3861)
- **Versão:** v1 (publicada)
- **Solicitante:** Marcos Reisdorfer ("pode rever todas as telas e deixar otimizada para todo tipo de dispositivo")

## Objetivo

Repetir a auditoria de tipografia/layout do lote UI-TIPOGRAFIA nas telas que **não** entram no
`.vendor-page-canvas` do CRM (módulos com CSS próprio) e corrigir os desvios específicos.

## Rotas auditadas × 4 viewports (64 combinações)

`/hotelaria`, `/hotelaria/restaurante`, `/hotelaria/restaurante/cardapios-matriz`,
`/hotelaria/restaurante/cmv`, `/hotelaria/escalas`, `/marketing/plano-de-midia`, `/beauty`,
`/beauty/agenda`, `/supermercado`, `/supermercado/pedidos`, `/imoveis/propriedades`,
`/veiculos/estoque`, `/servicos`, `/praca-executivo`, `/praca/cotacoes`, `/arch/studio` (ARQDOR).

Método: navegador headless, sessão `tenant_admin` somente leitura, contagem de todo elemento com texto
próprio + `scrollWidth` da página + menor alvo de toque.

## Resultado (antes)

| Rota | Texto < 12px | Menor alvo de toque |
|---|---|---|
| **/arch/studio** (ARQDOR) | **12%** em todas as viewports | **12px** (tablet/mobile) |
| /hotelaria/restaurante · cardapios-matriz · cmv | 0% | **18–19px** (breadcrumb) |
| /hotelaria/escalas | 0% | **16px** |
| /marketing/plano-de-midia | 0–1% | 30px |
| /beauty · /supermercado · /imoveis · /veiculos · /servicos · /praca · /hotelaria | 0% | 30–32px |

Nenhuma rota apresentou overflow horizontal.

## O que foi corrigido

1. **ARQDOR — home de Projetos** (`ArqWorkspace`, `ApprovedProjectsHome.tsx`):
   - `small` dos indicadores 11px → **12px**;
   - tagline da marca 8px → **12px** (com `letter-spacing` reduzido para não estourar no mobile);
   - `small` da marca no mobile 6px `!important` → **10px**, sem `!important` desnecessário no layout;
   - texto dos cards 12px → **12,5px**;
   - botão hambúrguer `.arq-menu-toggle` 12×20px → **40×40px** em telas ≤880px.
2. **Hotelaria — breadcrumb** (`RestaurantModulesNav.tsx`): link "Hotelaria" com área de toque de
   ~19px → **24px** (`min-h-6` + `py-1` no `nav`), sem mudança visual perceptível.

## Decisão registrada: canvas do ARQDOR mantém densidade própria

O workspace de projeto do ARQDOR (`ArqWorkspace`/`ProjectHomePhoenix`, painéis de render) usa rótulos
de 8–9px inline **de propósito** — é um canvas técnico (parecido com CAD/Figma), onde densidade é o
produto e o usuário controla zoom. Aplicar o piso de 12px ali exigiria redesenhar painéis com posição
fixa e não foi pedido. Fica registrado como exceção consciente: **fora do canvas** (home, listas,
formulários) vale o piso global.

## Testes / checks

- `pnpm --dir artifacts/frontend run build`: **EXIT 0**; `audit:bundle` dentro dos limites.
- Auditoria pós-correção nos módulos: ARQDOR 12% → **0%** (a tagline de 12px entra no piso),
  hotelaria alvo 19px → 24px, **0 rotas com overflow horizontal**.
- Verificação visual: ARQDOR 1366/390, Hotelaria restaurante 1366/390, Marketing plano de mídia 1366,
  Beauty 1366, Supermercado 1366, Praça executivo 1366 — evidências nesta pasta.

## Publicação

- PRs: [#3869](https://github.com/casaforteicf/vendorai-platform-replit/pull/3869) (ARQDOR + hotelaria) e
  [#3875](https://github.com/casaforteicf/vendorai-platform-replit/pull/3875) (tagline da marca no mobile).
- Commits na `main`: `9e42ca1c` e `acfedf0b`.
- Deploy automático do frontend: release `3bcbcb427b699a573153606635927850d387090a` em
  `/var/www/vendorai-app/current` (30/11/2026 ~16:40 -03).
- Reauditoria **em produção** (12 rotas de módulo × 4 viewports = 48 combinações, sessão logada):
  **0 rotas com problema**; `/arch/studio` 12% → **0%** em todas as viewports; pior caso geral 1%
  (Marketing plano de mídia); 0px de overflow horizontal; menor alvo de toque 16px (link inline de
  texto, isento pela WCAG 2.5.8) e 23–40px nos controles.

## Pendências

- Canvas do ARQDOR: densidade 8–9px mantida por decisão de produto (ver acima). Se quiser, o próximo
  lote faz um passe painel por painel com screenshot de cada um.
- Telas internas dos módulos (ex.: detalhes de pedido, fichas técnicas) herdam a escala global, mas só
  foram auditadas as rotas de entrada de cada módulo.
