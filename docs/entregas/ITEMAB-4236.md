# ITEMAB-4236 · Editor de origem e impressão única de A&B

22/12/2026 · Codex · v1 · feat/ab-origem-custo-20261222 · base 5e7b4efd758b2e8df3f32fc3c14c674130f83214. PR e commit identificados na branch deste lote.

## Escopo solicitado por Marcos Paulo
Unificar a impressão de serviço e abrir os itens do modelo semanal no calendário e no briefing. Compra usa o preço do catálogo de restaurante. Produção vincula uma ficha ativa e validada ou cria uma receita com rendimento, peso, preparo e ingredientes mensuráveis. A confirmação de preço compartilhado é explícita. Quantidade por pessoa substitui rateio. A gravação valida a versão do item e usa uma transação no hotel autenticado. Sem migração e sem envio externo.

A rota de cozimento usa a mesma impressão, com etapas opcionais. Simulação do café, ajustes da data e conferência de lançamentos ficam recolhidos. Fichas já materializadas em cardápios específicos mantêm seu próprio vínculo e continuam editáveis em ajustes da data. Não regravar históricos nem gerar pedidos. Para reverter a aplicação, reverter o commit. Preservar os cadastros realizados e revisar eventuais alterações de catálogo separadamente.

## Validação
Verificação de sintaxe com Babel, quatro casos de conversão/custo em executor local e simulação da rota com transação, autenticação e validação de entrada substituídas por objetos de teste. Conferidos compra, produção, recusa de edição desatualizada, preço compartilhado e reversão após insumo duplicado. Sem banco real. Testes React, Vitest oficial, builds, análise de isolamento e operação autenticada ainda pendentes. Dockerfile.itemab é apenas para validação isolada. Sem autorização implícita para promover esta imagem. Conferir no AJ o café de 22/12, a impressão com e sem etapas, os preços e o serviço escolhido após salvar. Integração e publicação pendentes.
