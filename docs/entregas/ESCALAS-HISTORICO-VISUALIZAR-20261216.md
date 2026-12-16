# ESCALAS-HISTORICO-VISUALIZAR-20261216 — Histórico da escala: visualizar em vez de restaurar

Atualização: 2026-12-16 · Versão: 1.0 · Branch: `feat/escalas-visualizar-versao-20261216`
Base: `913681e15` · Commit: `8a32478c0` · PR: [#4189](https://github.com/casaforteicf/vendorai-platform-replit/pull/4189)
Estado: **implementado e validado tecnicamente em worktree isolado da Contabo**; não homologado em navegador; sem merge, deploy ou publicação.

## 1. Objetivo e escopo autorizado

No histórico da tela Escalas (Hotelaria), substituir a ação **Restaurar** por **Visualizar**. A versão histórica deve abrir em modo somente leitura, sem confirmar restauração e sem alterar a escala atual. A rota de restauração do backend foi preservada.

## 2. Implementação

| Item | Arquivo |
|---|---|
| Linha do histórico troca "Restaurar" por "Visualizar" e abre a pré-visualização | `artifacts/frontend/src/pages/hotelaria/HotelEscalas.tsx` |
| Modal de versão histórica: consulta `GET /historico/:id`, mostra período, autores/status, KPIs e escala nominal por semana | `artifacts/frontend/src/pages/hotelaria/EscalaVersaoPreview.tsx` |
| Cobertura de que a versão é visualizada, não restaurada, e de que não há `POST /restaurar` | `artifacts/frontend/src/pages/hotelaria/HotelEscalas.test.tsx` |

Comportamento entregue:

- O botão da linha do histórico lê a versão com `GET /historico/:id`.
- O modal é explicitamente somente leitura e informa que a escala atual não foi alterada.
- A visualização não exige permissão de edição; a ação antiga de restaurar era bloqueada para não administradores e para edições não salvas.
- A função `restaurar` e a chamada `POST /historico/:id/restaurar` foram removidas do frontend. A rota continua disponível na API, sem uso pela interface.

## 3. Impacto e dependências

- Alteração restrita ao frontend de Hotelaria/Escalas.
- Usa a rota já existente `GET /api/tenants/:tenantId/hotelaria/escalas/historico/:id`, sem migration ou mudança de backend.
- Nenhum outro módulo consome o novo componente.
- O endpoint de restauração permanece intacto para eventual fluxo futuro autorizado.

## 4. Validação executada

| Verificação | Comando/evidência | Resultado |
|---|---|---|
| Teste do lote (worktree local) | `vitest run src/pages/hotelaria/HotelEscalas.test.tsx` | **1/1** |
| Teste do lote (Contabo isolado) | mesmo comando em `/opt/vendorai/worktrees/escalas-visualizar-20261216` | **1/1** |
| Typecheck | `tsc -p tsconfig.json --noEmit`, filtrado por `HotelEscalas` e `EscalaVersaoPreview` | **sem erros nos arquivos do lote**; o repositório tem erros anteriores em outros arquivos |
| Build do frontend (local) | `vite build --config vite.config.ts` | **EXIT 0** |
| Build do frontend (Contabo isolado) | mesmo comando no worktree temporário | **EXIT 0** |
| Auditoria de UI | `node ./scripts/audit-ui-integrity.mjs` | **bloqueada por regressões preexistentes** (205 × baseline 170); nenhum apontamento em `HotelEscalas`/`EscalaVersaoPreview` |

Evidência operacional: o worktree temporário da Contabo foi criado a partir do commit `8a32478c0`, validado e removido depois (`git worktree remove`), sem tocar em `/opt/vendorai/deploy-src`, em `current` ou nos containers.

## 5. Homologação, aprovação e publicação

- Homologação manual em navegador: **pendente** (não abri a tela autenticada).
- Aprovação do responsável: **pendente**.
- Merge: **não realizado**.
- Deploy/produção: **não realizados**.
- GitHub Actions permanece fora do fluxo; a validação foi feita no worktree isolado da Contabo.

## 6. Pendências e próximo passo

1. Revisar e aprovar o PR [#4189](https://github.com/casaforteicf/vendorai-platform-replit/pull/4189).
2. Após o merge na `main`, aguardar o auto-deploy do frontend, recarregar com Ctrl+Shift+R e conferir `Hotelaria → Escalas → Histórico → Visualizar vN`.
3. Confirmar em navegador que a escala atual permanece inalterada ao abrir e fechar a visualização.
4. Decidir, em lote separado, se a restauração deve voltar pela interface em um fluxo próprio e explícito. Hoje ela só existe na API.

## 7. Arquivos do lote

- `artifacts/frontend/src/pages/hotelaria/HotelEscalas.tsx`
- `artifacts/frontend/src/pages/hotelaria/EscalaVersaoPreview.tsx`
- `artifacts/frontend/src/pages/hotelaria/HotelEscalas.test.tsx`
- `docs/entregas/ESCALAS-HISTORICO-VISUALIZAR-20261216.md`
