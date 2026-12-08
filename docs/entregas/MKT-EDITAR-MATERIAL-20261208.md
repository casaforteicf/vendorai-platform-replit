# MKT-EDITAR-MATERIAL-01 — editar texto e imagem da peça na revisão

Data de abertura: 2026-12-08 · versão 1.0 · módulo Marketing / Painel de marketing → Conteúdos do plano

## Objetivo

Na revisão de uma peça já gerada, dar opção de **editar o material** — texto e imagem — sem gerar outra peça e sem consumir geração. Antes, a fila só mostrava a prévia: para corrigir uma palavra ou trocar uma foto era preciso "Nova versão" (nova geração) ou sair para a Criação.

## Escopo autorizado e situação

| Item | Situação |
|---|---|
| Editar legenda, gancho, texto e CTA da peça gerada | Concluído |
| Editar hashtags da peça gerada | Concluído |
| Trocar a imagem por upload próprio | Concluído |
| Escolher imagem da Biblioteca do tenant | Concluído |
| Gerar nova imagem com IA na própria peça | Concluído |
| Orientar a IA na nova imagem (ex.: trocar o texto que está na arte) | Concluído |
| Remover imagem / adicionar página em carrossel | Concluído |
| Rastro de autoria da edição (`result.manualEdit`) | Concluído |
| Peça aprovada volta para revisão ao ser editada | Concluído |
| Editar peça publicada | Fora do escopo (bloqueado na UI) |
| Editar vídeo (reels/TikTok/YouTube) nesta tela | Fora do escopo (continua no produtor de vídeo) |
| Histórico/rollback de versões da peça | Fora do escopo (lacuna registrada em MKT-CRIACAO-DEV) |
| Edição em lote de várias peças | Fora do escopo |

## Branch, commits e arquivos

- Branch: `feat/mkt-editar-material-peca` (base `origin/main` @ `35692532b`, com merge da main `8ab8a55b4`).
- Commit da implementação: `46d003a38` — `feat(mkt): editar texto e imagem da peça na revisão`.
- PR: [#4123](https://github.com/casaforteicf/vendorai-platform-replit/pull/4123) (aberto, aguardando revisão/merge).
- Arquivos alterados:
  - `artifacts/api-server/src/routes/content.ts` — rota `PATCH /tenants/:tenantId/content/:contentId/variations/:idx/text`.
  - `artifacts/api-server/src/lib/content-material.ts` (+ `.test.ts`) — regras da edição de texto.
  - `lib/db/src/schema/content_generations.ts` — tipo `ContentManualEdit` em `result` (jsonb; **sem migração**).
  - `artifacts/frontend/src/components/marketing/ContentProductionQueue.tsx` — botão "Editar", render do editor, reset de aprovação e evento no histórico.
  - `artifacts/frontend/src/components/marketing/ContentMaterialEditor.tsx` (+ `.test.tsx`) — editor de texto e imagem.
  - `artifacts/frontend/src/lib/marketing/material-edit.ts` (+ `.test.ts`) — rascunho/diff/mídia puros.

## Como funciona

1. **Texto:** `PATCH .../variations/:idx/text` altera só os campos enviados (hook, caption, text, cta, hashtags) na variação existente. Campo que a peça não exibe é recusado (422). Hashtags são normalizadas (trim, sem vazias, sem repetidas, até 40).
2. **Autoria:** a resposta grava `result.manualEdit = { variationIndex, fields, at, by }`; a prévia mostra "Editado manualmente em … por …".
3. **Aprovação:** se a peça estava `aprovado`, a edição devolve o item do calendário para `gerado` (volta para revisão) — no backend para texto e na fila para imagem, para que nunca fique "aprovado" um material diferente do aprovado.
4. **Imagem:** usa as rotas que já existiam — `PATCH .../variations/:idx/image` (upload/Biblioteca), `POST .../generate-image` e `.../regenerate-image` (IA, com a orientação digitada em `observations`), `DELETE .../image?imageIndex=` (remover). Nenhuma rota de storage mudou.
5. **Histórico:** cada edição registra a versão `content_manual_edit` no projeto de mídia da peça (mesmo histórico usado por geração/aprovação).

## Impacto e dependências

- Marketing (fila de produção e painel de marketing) — direto.
- Storage/R2 — sem mudança de contrato; reusa `/api/storage/uploads/request-url` + `PUT` e as rotas de imagem de `content.ts`.
- Banco — apenas jsonb (`content_generations.result`), sem migração e sem coluna nova.
- Criação avulsa (`Content.tsx`) — **não** alterada; lá a edição de texto continua local (não persiste). Lacuna conhecida, fora deste lote.
- Outros módulos: nenhum arquivo compartilhado alterado.

## Validação executada (evidência)

Base: worktree isolada `/root/vendorai-platform-replit/.worktrees/mkt-editar-material` (dependências instaladas com `pnpm install --no-frozen-lockfile`).

| Check | Comando | Resultado |
|---|---|---|
| Gate de tipos do backend | `../../node_modules/.bin/tsc -p tsconfig.launch-ci.json --noEmit` | **EXIT 0** |
| Build real do backend (esbuild) | `node ./build.mjs` | **EXIT 0** (`dist/index.mjs` gerado) |
| Teste das regras de texto (API) | `pnpm exec vitest run src/lib/content-material.test.ts` | **5/5 passam** |
| Build real do frontend (Vite) | `pnpm run build` | **EXIT 0** + `audit:bundle` dentro do orçamento |
| Testes do frontend (novos) | `pnpm exec vitest run src/lib/marketing/material-edit.test.ts src/components/marketing/ContentMaterialEditor.test.tsx` | **11/11 passam** |
| Tipos do frontend | `pnpm run typecheck` | 283 erros **pré-existentes** na base; **0** nos arquivos alterados (confirmado por filtro) |
| UI integrity | `pnpm run audit:ui` | **0 achados** nos arquivos novos; gate continua vermelho pelo passivo da base (207 vs baseline 170; 66 vs 56) |
| Tenant isolation | `pnpm run audit:tenant:baseline` | Rota nova marcada `// tenant-audit: reviewed ...` e **não** listada; total 1001 vs baseline 580 é passivo pré-existente da base |

## Homologação, aprovação e publicação

- Estado: **validado tecnicamente** (build + testes acima), **sem homologação**.
- O resultado do merge com a main atual (`8ab8a55b4`) foi revalidado: `tsc` launch-ci **EXIT 0**, `build.mjs` **EXIT 0**, `vite build` **EXIT 0**.
- Deploy/homologação na Contabo: pendente (depende de merge na main; auto-deploy só ocorre no merge).
- Produção: não tocada.
- Rollback previsto: reverter o commit/PR; nenhuma migração aplicada, então rollback é só código.

## Pendências e próximo passo

1. Revisão do PR + merge (autorização do dono).
2. Após merge, conferir auto-deploy do backend/frontend e testar em homologação/produção: abrir "Editar" numa peça de Feed, salvar texto, trocar imagem e aprovar.
3. Fora deste lote: persistir edição de texto também na Criação avulsa (`Content.tsx`) e versionamento/rollback de peça (MKT-CRIACAO-DEV, falha 9).

Atualizado em: 2026-12-08.
