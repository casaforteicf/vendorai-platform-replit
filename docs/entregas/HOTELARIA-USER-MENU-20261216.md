# HOTELARIA-USER-MENU-20261216 — Menu de conta no topo da Hotelaria

**Versão:** 2026.12.16
**Estado:** implementado e validado com build + teste headless em preview; PR em draft; merge e publicação pendentes
**Branch:** `fix/hotelaria-user-menu-20261216`
**Commit de código:** `66a8e8dd1f952554d0283dd00592bb167e60a949`
**Base:** `main` em `913681e154f2cb5bb65420154b5b18b29064bfc8`
**PR:** [#4190](https://github.com/casaforteicf/vendorai-platform-replit/pull/4190) (draft)
**Data de atualização:** 2026-12-16

## Objetivo e escopo autorizado

Corrigir o bloco do usuário no topo direito da Hotelaria: ele mostrava o nome (ex.: “Marcos Paulo R…”) como texto estático, selecionava o texto ao clicar e não oferecia menu/ação para sair do sistema. O escopo é somente frontend; não há alteração de API, banco ou dados.

## Implementado

- `artifacts/frontend/src/pages/hotelaria/HotelariaShell.tsx`:
  - o bloco do usuário passou de `<div>` para `<button>` com avatar, nome e chevron;
  - `aria-haspopup="menu"`, `aria-expanded`, `aria-controls` e `aria-label` contextual;
  - menu com nome, e-mail e a ação **Sair**;
  - `select-none` para impedir a seleção acidental do texto;
  - fechamento do menu ao clicar fora ou pressionar `Escape`;
  - **Sair** chama `logout()` do `AuthContext` (remove token/cache e navega para `/login`).
- Nenhuma mudança em backend, banco, permissões ou dados.

## Validação

- **Build do frontend:** `VITE_MULTI08_PROJECT_ACL=true pnpm exec vite build --config vite.config.ts` — **exit 0**.
- **Typecheck completo do frontend:** continua falhando em erros preexistentes do `main` (arquivos como `ConceptClientBriefPanel.tsx`, `ConceptWebGLScene.tsx`, `Projetos.tsx`, etc.); **nenhum erro aponta `HotelariaShell.tsx`**.
- **Auditoria de UI (`audit:ui`):** falha por regressões preexistentes no baseline (`httpContractHighs: 206/170`, `visibleErrorHighs: 66/56`, `generatedMutateAsyncErrorHighs: 24/23`, `formButtonHighs: 8/0`); **nenhuma menção a `HotelariaShell`**.
- **Teste headless em preview local do build**, com proxy somente leitura para a API de produção e JWT de teste do admin `develop@ajhotel.com.br` / tenant AJ THERMAS:
  - bloco do usuário renderizado como `BUTTON`, `aria-label="Menu da conta de Marcos Paulo Reisdorfer"`, `aria-haspopup="menu"`, `user-select: none`;
  - clique abriu o menu com nome, e-mail e `Sair`;
  - clique em **Sair** navegou para `/login` e removeu `vendorai_token` do `localStorage`.
- O preview rodou em container temporário na rede `vendorai-prod`; o container, o JWT de teste e os arquivos temporários foram removidos em seguida. Não houve gravação de dados em produção.
- O teste de UI foi executado sem clicar em “Salvar rascunho” ou “Aprovar”.

## Publicação e situação

- **PR #4190 está em draft.** Não houve merge, promoção ou publicação.
- Produção permanece no frontend `main-913681e15`.
- O merge na `main` dispara o auto-deploy do frontend; a publicação depende de autorização explícita do responsável.
- Após o deploy, o navegador que mantiver a aba antiga deve ser atualizado com `Ctrl+Shift+R`.

## Pendências

1. **Autorização para merge/publicação** do PR #4190.
2. Após publicar, confirmar o menu de conta/Sair no frontend de produção; o usuário deve fazer hard refresh na aba que já estava aberta.
