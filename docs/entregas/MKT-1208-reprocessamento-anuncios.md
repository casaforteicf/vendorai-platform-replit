# MKT-1208 · Reprocessamento de anúncios · 2026-12-08

Implementado na branch `fix/mkt-ad-draft-retry-20261208` nos commits `82f6511` e `6404069`. Os componentes `MediaPlanAutoProductionBridge.tsx` e `MediaPlanFailedRetryBridge.tsx` compartilham os controles usados na criação de rascunhos. O reprocessamento continua restrito aos itens com falha e preserva orçamento zero até revisão. A alteração afeta os anúncios do Plano de Mídia e reaproveita os contratos existentes do Vendor Brain e da API de publicidade.

A Contabo retornou erro de SSH no preflight do lote. Typecheck, build, homologação, merge e publicação pendentes. Após regularizar o operador de release, validar a criação do rascunho no Google Search e conferir que as peças concluídas não são duplicadas. Registro atualizado em 2026-12-08.
