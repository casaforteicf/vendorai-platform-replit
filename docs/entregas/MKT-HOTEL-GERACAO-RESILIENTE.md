# Marketing · geração resiliente no hotel

2026-12-09. Branch `codex/marketing-hotel-geracao-resiliente`.

A criação avulsa aceita a oferta preenchida sem exigir que seja fixada. A API registra as falhas de consultas auxiliares de catálogo, desempenho, criadores, contexto e acervo, preservando a geração de texto. A política de mídia do tenant continua obrigatória e hotelaria continua usando o acervo próprio. O frontend mostra o identificador da requisição quando a API o devolve.

Em produção, o teste anterior retornou HTTP 500 genérico. Os logs do banco mostram erros de permissão na tabela de catálogo, sem correlação suficiente para atribuir a causa exata daquele teste. Aceite: reproduzir a criação avulsa com quatro fotos reais e confirmar a remoção em lote depois de reabrir o rascunho. Build e homologação pendentes no momento do commit. Sem migração.
