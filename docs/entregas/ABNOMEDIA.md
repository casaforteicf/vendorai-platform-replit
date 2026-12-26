# ABNOMEDIA-4241 · v1 · 26/12/2026
Responsável Codex · fix/ab-cardapio-data-20261226 · PR #4241
Base de referência dadbc63b9. Histórico 7f626f53 (ServicoDialog), e5e31021 (BriffingPrint), 035ee4a4 (CardapioDia.test), c21871a5 (Dockerfile.abnomedia).

Em 26/12 o almoço de 18 fichas exigia abrir Ajustes só desta data. Proteínas sem rateio impediam até renomear. A edição pelo briefing agora destaca o nome, adicionar e retirar. Renomear envia apenas nome ao PATCH existente. Para edição de itens, percentuais em branco mantêm porções diretas. Rateio iniciado requer 100% do grupo. Modelo semanal separado. Sem alteração de API ou banco.

Verificação local de sintaxe TSX e quatro casos com assert concluída. Validação isolada com Dockerfile.abnomedia, homologação, autorização específica de publicação, merge e produção a conferir pelo histórico do PR. Imagem apenas para validação. Não gravar testes em produção. Verificar em base isolada o PATCH por ID, reabrir após salvar, conferir outra data e impressão. Reversão pela versão anterior da interface, preservando dados.
