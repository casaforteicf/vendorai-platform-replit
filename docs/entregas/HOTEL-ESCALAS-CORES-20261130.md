# HOTEL-ESCALAS-CORES — paleta semântica e contraste da tela Escala (A&B)

- **Lote:** HOTEL-ESCALAS-CORES-20261130
- **Versão:** v1 (design de cores)
- **Data de abertura:** 2026-11-30
- **Última atualização:** 2026-12-01
- **Responsável:** agente DeepSeek Harness (execução), Marcos Reisdorfer (autorização)
- **Estado:** **publicado em produção** (merge `8291bf212` + deploy de frontend verificado)

## Origem

Solicitação do usuário em 2026-11-30 com print da tela **Hotelaria → Escalas**:
"sobre o design de cores esta confuso e pouco claro as informações".

## Objetivo

Fazer a cor voltar a significar alguma coisa na tela Escala e garantir leitura em
tema claro e escuro, sem alterar regra de negócio, contrato de API ou fluxo.

## Escopo autorizado

Correção do sistema de cores/hierarquia visual da página `HotelEscalas.tsx`
(artefato frontend). Fora do escopo: layout/IA das abas, regras de escala,
exportação/impressão (`escala-print.ts`), backend, banco, deploy.

## Diagnóstico (medido no print + código)

| # | Defeito | Evidência |
|---|---|---|
| 1 | Duas paletas no mesmo ecrã: faixas pretas fixas (`#0b0b0b`, `#111`, `#141414`, `#151515`, `#2a2104`) com texto creme/dourado do tema escuro, enquanto cartões e inputs vinham de `bg-card` (branco no tema claro) | print do usuário; `HotelEscalas.tsx` (HEAD) |
| 2 | Contraste abaixo de AA: `#d8c88d` em branco **1.67:1**, `#b9ae91` em branco **2.20:1**, branco em `#98958a` (th) **3.00:1** | cálculo WCAG sobre o print |
| 3 | Amarelo com 5 papéis: marca, título da página, número de KPI, nome do colaborador, rótulo de total e a célula **F (folga)**; âmbar também era "aviso" | `text-[#ffd12a]` em 10 pontos do arquivo |
| 4 | Peso visual invertido: "folga" (exceção) em dourado saturado, "trabalha" (regra) em verde-pálido | chips `#f8d365` × `#d9eee6` |
| 5 | Legenda "T = trabalha · F = folga" só abaixo da tabela, fora da dobra; 12x36 parecia clicável | print + código |
| 6 | 6 superfícies escuras quase idênticas (`#0b0b0b`, `#111`, `#141414`, `#151515`, `#2a2104`, hover `#211d10`) → tudo parece a mesma caixa | código |
| 7 | Classes Tailwind inválidas não renderizavam os blocos de Validação (`border-red-500/30/40`, `bg-amber-500/15/20`, `border-emerald-500/30/40`) | código (HEAD) |
| 8 | Logo `logo-full-dark.svg` (texto branco) fixo → invisível sobre cartão claro no tema claro | `public/logo-full-dark.svg` (`#FFFFFF`) |
| 9 | Nav de setores com ativo em `--primary` (azul) enquanto a tela inteira usava dourado | `HotelSectorNav.tsx` + print |

## Itens concluídos

1. **`escala-theme.css` (novo)** — paleta semântica escopada, com variante clara e
   escura e comentário de papel por token: `--esc-accent` (ação/seleção/marca),
   `--esc-work-*` (trabalha), `--esc-off-*` (folga), `--esc-ok-*`, `--esc-info-*`,
   `--esc-warn-*`, `--esc-danger-*`, mais superfícies/lastro.
2. **`HotelEscalas.tsx`** — JSX reescrito para os tokens; **zero** `#rrggbb` solto
   (`grep -c "#[0-9a-fA-F]\{6\}"` = 0). Classes `esc-card`, `esc-btn`, `esc-tab`,
   `esc-badge`, `esc-chip`, `esc-alert`, `esc-th`, `esc-td`, `esc-legend`, `esc-modal`.
3. **Contraste AA nos dois temas** — todos os pares texto/fundo ≥ 4.5:1 (claro:
   5.15–17.7:1; escuro: 6.48–16.3:1). Tabela de medições no PR #3857.
4. **Hierarquia** — 3 níveis de superfície; título e KPIs voltam a cor de texto
   (dourado passa a ser exclusivo de ação/seleção/marca).
5. **Clareza da grade** — legenda T/F acima da tabela; `aria-label` por chip;
   fim de semana marcado no cabeçalho; 12x36 com `disabled` real; tooltip mantida.
6. **Status** — deixou de ser faixa preta; virou linha de superfície com badge
   semântico (rascunho neutro, aprovado azul, publicado verde).
7. **Bugs de classe** da aba Validação corrigidos (blocos de alerta voltam a aparecer).
8. **Tema** — logo alterna por `dark:`; nav de setores com ativo dourado na tela
   (override escopado ao `nav[aria-label="Setores da Hotelaria"]`).

## Itens pendentes / fora deste lote

- `lib/escala-print.ts` (impressão/PDF) mantém paleta própria para papel — não revisada.
- Requadros de KPI e agrupamento dos 7 botões de ação do cabeçalho (CSV/Backup/
  Importar/Histórico) continuam iguais; candidatos a "overflow menu" em lote futuro.
- Chips T/F com 38px (abaixo de 44px de toque); decisão de densidade deixada para
  o dono do produto.
- Tema "system"/"clock": a página segue os tokens, mas só foi conferida em claro e escuro.

## Branch, commits e PR

- **Branch:** `feat/escala-cores-20261130` (a partir de `origin/main` `e1e3d02e6`; atualizada com merge de `origin/main` `72de1cb2d` em 2026-12-01)
- **Commit de código:** `509b85cc9` — `fix(escala): paleta semântica única e contraste AA no claro e no escuro`
- **Commit de registro:** o deste arquivo
- **PR:** [#3857](https://github.com/casaforteicf/vendorai-platform-replit/pull/3857) — **mergeado** (squash)
- **Arquivos alterados:**
  - `artifacts/frontend/src/pages/hotelaria/HotelEscalas.tsx`
  - `artifacts/frontend/src/pages/hotelaria/escala-theme.css` (novo)
  - `docs/entregas/HOTEL-ESCALAS-CORES-20261130.md` (este)
  - `docs/entregas/assets/HOTEL-ESCALAS-CORES-20261130/*.png` (antes/depois)

## Impacto e dependências

- **Telas afetadas:** apenas `/hotelaria/escalas`. Componentes compartilhados
  (`HotelSectorNav`) receberam somente um override CSS escopado a `.escala-page`.
- **Backend/API/banco:** nenhum arquivo tocado.
- **Bundle:** chunk da página 60 kB → 58.5 kB; CSS da página 10.4 kB (novo chunk).
- **Risco de colisão:** baixo (arquivo isolado); o CSS novo não define utilitários
  globais.

## Validação executada (evidências)

| Check | Comando | Resultado |
|---|---|---|
| Typecheck | `./node_modules/.bin/tsc -p tsconfig.json --noEmit` | sem erro em `HotelEscalas.tsx`; repo mantém erros pré-existentes em outras páginas (ex. `Ingredientes.tsx`, `supermercado/*`) |
| Build | `./node_modules/.bin/vite build --config vite.config.ts` | **EXIT 0** — 1m39s |
| Build pós-merge | mesmo comando no resultado do merge com `72de1cb2d` (escala tipográfica #3890) | **EXIT 0** — 1m13s; imagens de prévia regeneradas |
| Orçamento de bundle | `node ./scripts/audit-bundle-budget.mjs` | **OK** — "Todos os limites críticos estão dentro do orçamento" |
| UI integrity | `node ./scripts/audit-ui-integrity.mjs` | **falha pré-existente**: 192/65/8 em `origin/main` limpo (`/tmp/wt-main`) e idênticos aqui; 0 achados em `HotelEscalas.tsx` |
| Encoding | `node scripts/check-source-encoding.mjs` | OK |
| Contraste | cálculo WCAG (script) | ≥ 4.5:1 em todos os pares, claro e escuro |
| Prévia visual | Chrome headless sobre réplica do markup com o CSS do build | `assets/…/comparativo-claro.png`, `comparativo-escuro.png` |

> A prévia visual é uma réplica estática do markup novo (mesmas classes e CSS do
> build), não uma captura do app autenticado. Homologação em navegador real
> continua necessária.

## Homologação / aprovação / publicação

- **Aprovado:** sim — autorização do dono em 2026-12-01 ("mergear agora e acompanhar o deploy")
- **Merge:** squash `8291bf212d055bb3c8e9d55ea6197b4b12ccfacc` na `main` (PR #3857, 2026-12-01 10:34Z)
- **Publicado:** sim — auto-deploy de frontend (cron Contabo) concluído e verificado em
  2026-12-01 ~07:40 (UTC-3)
- **Homologado (verificação técnica em produção):**
  - `index-local-BUVi3I_q.js` → `AppLegacy-local-DJINcwS6.js` → `HotelEscalas-local-BRhog3H7.js`
  - bundle da página com **58.545 bytes**, contém `escala-page` (2 ocorrências) e **zero**
    `bg-[#0b0b0b]`/`bg-[#111]` (a paleta antiga sumiu do ar)
  - CSS da página `HotelEscalas-local-DC86_k5D.css`, **10.426 bytes**, HTTP **200**
  - `audit-bundle-budget` OK no build publicado
- **Rollback:** `ln -sfn /var/www/vendorai-app/releases/<sha-anterior> /var/www/vendorai-app/current`
  ou reverter o commit `8291bf212`
- **Pendente de conferência humana:** validação visual do dono nos dois temas
  (`Ctrl+Shift+R` em `app.appvendorai.com/hotelaria/escalas`)

## Bloqueios

Nenhum bloqueio técnico. O gate `audit-ui-integrity` está vermelho **desde antes**
deste lote por dívida de outras páginas (baseline 170/56/0 vs 192/65/8); o CI/dev
precisa de decisão própria sobre baseline — não é regressão desta entrega (evidência
na tabela acima).

## Próximo passo

1. Conferência visual do dono em `app.appvendorai.com/hotelaria/escalas` (claro e escuro).
2. Se aprovado visualmente, reutilizar `escala-theme.css` como base para Arqdor e
   demais telas com paleta própria (evitar nova divergência de tokens).
3. Decidir sobre o baseline do `audit-ui-integrity` (dívida de outras páginas,
   registrada como bloqueio alheio a este lote).
