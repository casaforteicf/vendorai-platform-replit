# ABNOMEDIA-4241 · v1 · 26/12/2026
Responsável Codex · fix/ab-cardapio-data-20261226 · PR #4241
Base de referência dadbc63b9. Histórico 7f626f53 (ServicoDialog), e5e31021 (BriffingPrint), 035ee4a4 (CardapioDia.test), c21871a5 (Dockerfile.abnomedia).

Em 26/12 o almoço de 18 fichas exigia abrir Ajustes só desta data. Proteínas sem rateio impediam até renomear. A edição pelo briefing agora destaca o nome, adicionar e retirar. Renomear envia apenas nome ao PATCH existente. Para edição de itens, percentuais em branco mantêm porções diretas. Rateio iniciado requer 100% do grupo. Modelo semanal separado. Sem alteração de API ou banco.

Verificação local de sintaxe TSX e quatro casos com assert concluída. Validação isolada com Dockerfile.abnomedia, homologação, autorização específica de publicação, merge e produção a conferir pelo histórico do PR. Imagem apenas para validação. Não gravar testes em produção. Verificar em base isolada o PATCH por ID, reabrir após salvar, conferir outra data e impressão. Reversão pela versão anterior da interface, preservando dados.

## v2 · criação sem ficha
No Temático 11h, o nome Mexicano não habilitava o salvamento. ServicoDialog oferece Salvar rascunho sem pratos, reabre rascunhos inativos vazios e ativa pelo mesmo ID ao salvar a primeira ficha. A rota ab_cardapios.ts aceita lista vazia na criação explicitamente inativa e impede ativação vazia. O PATCH de um cardápio ativo continua exigindo itens quando a lista é enviada. Sem migração. Publicar API antes da interface.

Sete cenários locais verificados com assert e simulação de POST/PATCH incluindo recusa de ativação vazia. Simulação sem Zod e PostgreSQL. Ainda pendentes em ambiente isolado o build, a persistência e a reabertura pelo navegador. Reverter a interface antes da API. Os rascunhos permanecem inativos no banco.

## v3 · insumos por porção em kg
EditorItemCardapio e ab_cardapio_matrizes passam a aceitar ficha-base de uma porção sem rendimento total informado e sem peso final conhecido. Informar quantidade por porção e preço por kg para massa. Conservar unidades de estoque e exigir confirmação para mudar preços compartilhados. PrecosReceita e ab_fichas preservam centavos no cadastro em g. O rendimento opcional apenas multiplica o lote e não altera o consumo individual. Sem conversão arbitrária de volume ou contagem para massa.

Antes da API e da interface validar em cópia isolada a migração 20261226_ab_preco_kg.sql. A coluna compartilhada insumos.preco_unitario passa de numeric(15,4) a numeric(16,5). Verificar espaço, dependências de views, backup e janela de bloqueio antes da execução. A migração não foi aplicada. Em reversão manter a precisão ampliada para não perder centavos. Em caso de divergência entre escrita e leitura, a transação de preço deve voltar por inteiro.

Testes locais de sintaxe, conversão e reabertura simulada com 0,200 kg e 39,99 reais por kg passaram para cadastro em g e kg. Para 99 porções a quantidade é 19,8 kg e o custo arredondado ao fim é 791,80 reais. Verificar no ambiente isolado as duas rotas, o consumo por porção, a preservação de estoque e a precisão nos demais consumidores do catálogo. Vitest completo, migração, build e publicação pendentes.

## v4 · edição por kg e prévia do serviço
No editor semanal e no painel de preços da receita, todos os preços de entrada são em R$/kg. Para itens contados, informar kg por unidade. Para volume, informar kg por litro. A migração também adiciona insumos.ab_kg_referencia, sem preencher pesos fictícios. As unidades de consumo e estoque continuam intactas. Confirmar alterações de catálogo. Não usar a versão anterior do SQL. Aplicar antes da API e da interface, somente após testar em cópia isolada. Em reversão preservar a coluna e a precisão.

EditorItemCardapio recebe a base do serviço por BriffingPrint e ServicoDialog. Dados opcionais da ficha recolhidos. Testes locais de cálculo em g, kg, ml, L e un, conversão inversa, recusa de peso inválido e projeção por equivalentes passaram com dados simulados. Sem execução de Vitest, migração ou gravação real. A prévia do modelo semanal não substitui as fichas de um cardápio já salvo.
