# MKT-4142 · Validação de materiais guiados

Atualizado em 2026-12-09. Branch `codex/marketing-validacao-materiais`, base `5614896`. Continuação da PR #4141.

A fila de campanha abre com o filtro adequado. A geração guiada de carrossel usa até quatro fotos selecionadas e solicita imagens para os espaços restantes. Uma falha parcial preserva a legenda e as imagens disponíveis para revisão. A API e a fila exigem quatro imagens distintas nas novas gerações marcadas com esse modelo. A verificação do conteúdo e da ordem visual segue com o operador. Materiais legados conservam o fluxo anterior.

A API grava o direcionamento e os ativos na própria geração. Trocar ou regenerar a imagem principal preserva os demais cards e o registro da geração. Alterações em `content.ts`, `content_calendar.ts`, `ContentProductionQueue.tsx`, `CampanhasHub.tsx` e `media-plan-execution.ts`. Sem migração.

Validação local: seis cenários da regra de contagem passaram (legado, quatro imagens, duplicata, outra variação, ausência de imagens e excesso). `git diff --check` executado. Build e teste autenticado da produção de uma peça, alteração de legenda, retorno à revisão e aprovação pendentes no momento do commit. O registro do build, a revisão e a publicação ficam na PR.
