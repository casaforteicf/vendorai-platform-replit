# Marketing de hotelaria com fotos reais

Atualizado em 2026-12-09. Branch `codex/marketing-fotos-reais-hotel`, baseada no merge da PR #4141.

A geração de peças e capas do plano de mídia utiliza a biblioteca do tenant hoteleiro. A seleção considera o tema da peça e prioriza fotos explicitamente escolhidas que pertençam ao acervo. A seleção usa uploads e importações, com exclusão de ativos registrados como gerados. Sem acervo disponível, a geração direta mantém o rascunho de texto e a fila automática informa a necessidade de adicionar fotos. O editor permite marcar várias imagens e removê-las em uma operação, mantendo o arquivo na biblioteca e enviando uma peça aprovada de volta à revisão. O endpoint mantém a compatibilidade com remoção individual.

A alteração não requer migração. Aceite de homologação: usar uma campanha com acervo e outra sem fotos, conferir a origem visual e testar a remoção em lote preservando texto, demais imagens e arquivos da biblioteca. Testar uma campanha não hoteleira para confirmar o fluxo de imagem existente.
