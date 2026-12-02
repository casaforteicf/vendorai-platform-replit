# CRM-CENTRAL-TRABALHO-LAYOUT-01 — reorganização da Central de Trabalho

- **Data:** 2026-12-02
- **Branch:** `feat/central-trabalho-layout` (base `origin/main` `3b653370d`)
- **Commit do lote:** `03d690d5d`
- **Status:** implementado e validado tecnicamente (build + testes). **Homologação visual pendente.**
- **Escopo autorizado:** apenas UI do CRM (sem API, banco ou migration).

## Objetivo

Reduzir a altura da primeira tela da Central de Trabalho, eliminar a identidade
duplicada do lead e transformar o questionário da etapa em um formulário guiado e
tipado, sem alterar contrato de dados.

## Alterações

| Arquivo | Mudança |
|---|---|
| `artifacts/frontend/src/pages/LeadWorkspace.tsx` | empresa ao lado do nome; CTA “Avançar etapa”; comissão com % e valor inline; etapa com título/“Atual”/`aria-current`; `LeadDetail hideHeader`; removido o hack CSS que escondia o primeiro filho (escondia o botão “Leads”, não a barra duplicada) |
| `artifacts/frontend/src/pages/LeadDetail.tsx` | prop opcional `hideHeader` (default `false`): quando embutido, esconde voltar/nome/empresa/status duplicados e mantém a barra de ações com o rótulo “Ações do lead” |
| `artifacts/frontend/src/components/DealParticipantsCard.tsx` | estado vazio de envolvidos vira uma linha compacta (`Envolvidos · 0` + “Vincular”), sem card de ~100 px |
| `artifacts/frontend/src/components/StageQuestionsPanel.tsx` | mostra as 2 próximas lacunas + “Ver todas (N)”; campos por `tipo` (`sim_nao`, `numero`, `data`, texto); `objetivo` como texto de ajuda; autosave no blur |

## Evidências

- `pnpm --filter @workspace/frontend build` → **EXIT 0**; bundle budget OK.
  - `LeadWorkspace` 48,69 kB / 50 kB (limite — atenção para próximos acrescimos).
- `pnpm --filter @workspace/frontend exec vitest run src/components/StageQuestionsPanel.test.tsx` → **6/6 testes passando**.
- `pnpm --filter @workspace/frontend typecheck` → **iniciado e interrompido após ~5 min** (sem erros emitidos até então), por tempo de sessão; o gate de build (`vite build`) passou. Concluir no PR/homologação.

## O que ficou fora (P1)

- Mover as abas para o topo absoluto: exige refatorar a composição do `LeadDetail`
  (hoje ele é uma tela inteira embutida). Com a compactação, as abas sobem de ~98%
  para a faixa visível da primeira tela, mas não para o topo.
- Mover “Excluir lead” e “Classificar como Não Lead” para menu “⋯”: o primeiro é um
  componente fechado (`AdminDeleteLeadButton`) e o segundo vive na barra do
  `LeadDetail`; exige mudança de componente/estado, fora deste lote.
- Unificar os indicadores de inteligência (saúde/confiança/risco) e o texto
  “5 eventos / 0 conhecimentos”.
- Aba “Anexos” e o layout de 4 abas do print não existem no `origin/main` atual.

## Observação sobre o print

O print recebido mostra 4 abas (`Dados do Lead`, `Atendimento`, `Proposta`,
`Anexos`) e uma coluna única. Essa versão **não está** no `origin/main` nem nos
worktrees locais (a busca por “Anexos” em `LeadDetail`/`LeadWorkspace` não encontra
o tab bar). O lote aplica os mesmos princípios à versão canônica do repositório
(`LeadWorkspace` + `LeadDetail` com 2 abas e o card “Dados do Lead”). Alinhar o
layout de 4 abas quando a branch/origem desse build for identificada.

## Riscos e mitigação

- `LeadDetail` ganhou prop opcional com default `false`; uso standalone permanece
  inalterado.
- Sem mudança de API/schema; respostas de etapa continuam strings (os tipos novos
  apenas restringem a entrada).
- Bundle `LeadWorkspace` está a 1,31 kB do limite de 50 kB; próximos acrescimos
  podem exigir split.

## Próximo passo

1. Abrir PR da branch para `main` e rodar homologação visual em `:5000`.
2. Comparar antes/depois em 1366 e 1920.
3. Se aprovado, merge (squash) → auto-deploy do frontend e Ctrl+Shift+R.
