# D-01 — Fundação do alinhamento de design

- **Lote:** D-01 (Fundação)
- **Versão:** 1.0
- **Data de atualização:** 2026-11-28
- **Estado:** implementado e parcialmente validado (paridade + auditoria). Captura e baseline pendentes de ambiente.
- **Spec:** `docs/superpowers/specs/2026-11-27-alinhamento-design-sistema-design.md` (commit `c6f0c6637`)
- **Plano:** `docs/superpowers/plans/2026-11-28-d01-fundacao-e-baseline.md`

## Objetivo

Criar a norma executável do design do sistema: camada semântica de tokens, contrato dos 12 primitivos, paridade TS↔CSS, auditoria estática, captura de cenários, configuração e fichas dos 8 cenários de referência. **Nenhuma tela é alterada neste lote.**

## Escopo autorizado

Fundação (D-01) aprovada pelo solicitante em 2026-11-27, junto com a spec. D-02 (baseline) depende de captura em homologação.

## Concluído

| Item | Artefato |
|---|---|
| Camada semântica de tokens | `artifacts/frontend/src/styles/semantic-tokens.css` + import em `main.tsx` antes de `index.css` |
| Paridade TS↔CSS | `artifacts/frontend/src/styles/tokensParity.ts`, `tokensParity.test.ts`, `scripts/design-tokens-parity.mjs` |
| Contrato de tokens | `docs/design/contrato/tokens.md` |
| Contrato dos 12 primitivos | `docs/design/contrato/componentes.md` |
| Registro de exceções | `docs/design/contrato/EXCECOES.md` |
| Rubrica operacional | `docs/design/RUBRICA.md` |
| Configuração dos cenários | `design.config.json` (8 cenários, 3 viewports, 2 temas) |
| Fichas de cenário | `docs/design/cenarios/C1…C8` |
| Auditoria estática | `scripts/design-audit.mjs` + relatório `docs/design/auditoria-2026-11-28.json/.md` |
| Captura | `scripts/design-capture.mjs` (implementado; execução pendente) |

## Pendente

- **D-02 Baseline:** captura real dos 8 cenários em homologação + pontuação da rubrica + `baseline-<data>.md/.json`. Bloqueado por credenciais de homologação e Chromium/puppeteer indisponíveis nesta sessão.
- **Validação vitest:** `tokensParity.test.ts` escrito, não executado (worktree sem `node_modules`). Rodar no gate com `pnpm install`.
- **Validação de build:** não executada neste lote (mudança de CSS/`main.tsx` precisa de `vite build` na Contabo antes de homologar).

## Decisões de implementação

1. **Escala de espaçamento não migrada no D-01.** `--vendor-space-1..6,8` já existe em `vendorai-ui2.css` com valores fora da base 4px (5 = 20px, 8 = 32px). Mover ou renomear mudaria layout. A consolidação com mapa de equivalência fica no D-03; o audit acusa duplicação de nome entre folhas.
2. **Nenhum `--vendor-*` existente foi redefinido.** Os novos nomes usam `var()` sobre os primitivos de `theme.css`; a cascata legada segue intacta.
3. **C8 não gera captura própria** — reaproveita C1–C7 e registra os estados manuais na ficha.

## Validações executadas (evidência)

| Comando | Resultado | Evidência |
|---|---|---|
| `node scripts/design-tokens-parity.mjs` | **exit 0** — 25 pares, 0 divergências | saída registrada; teste também em `tokensParity.test.ts` |
| `node scripts/design-audit.mjs --out docs/design/auditoria-2026-11-28.json` | **exit 0** — config válida, 1.641 arquivos auditados | `docs/design/auditoria-2026-11-28.json` + `.md` |
| `node scripts/design-capture.mjs --dry-run` | **exit 3** — 48 imagens previstas; Chromium e puppeteer-core ausentes | bloqueio de ambiente, não de código |

Números do baseline de auditoria (2026-11-28, `artifacts/frontend/src`): **9.771 ocorrências** — 4.302 cores literais, 1.729 `!important`, 3.738 estilos inline em JSX, 2 overrides de tema fora de folha de tema.

Achado real durante a implementação: o audit detectou `--vendor-space-*` definido em duas folhas; a duplicação foi removida do arquivo novo (não da folha legada) e o critério passou a ser verificado automaticamente.

## Impacto e dependências

- **Frontend:** um import novo de CSS antes de `index.css`; sem mudança de valor ou seletor. Risco de cascata mitigado por não redefinir nomes.
- **D-02** depende de ambiente de homologação (credenciais + Chromium).
- **D-03/D-04** dependem do baseline para priorizar cenários.

## Git

- Branch: `docs/design-01-alinhamento` (worktree `.worktrees/design-01-alinhamento`)
- Commits deste lote: ver `git log` da branch (spec `c6f0c6637` + commits de fundação)
- PR: não aberto nesta execução (não solicitado)
- Produção: **inalterada**; nenhum merge/deploy

## Bloqueios reais

| Bloqueio | Responsável | Próximo passo |
|---|---|---|
| Captura autenticada exige credenciais de homologação e Chromium | solicitante / ambiente Contabo | rodar `design-capture.mjs` na Contabo com `DESIGN_CAPTURE_*` |
| `vitest` exige dependências instaladas no checkout | gate Contabo | `pnpm install` e rodar o teste de paridade |
| Build do frontend não executado neste lote | gate Contabo | `vite build` antes de homologar |
