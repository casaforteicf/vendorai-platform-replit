# A&B • edição de preços na ficha • 26/12/2026

Codex • fix/ab-insumos-preco-20261226 • base 6b8e68712 • PR e commit no histórico GitHub desta entrega.

Na ficha de maminha de 26/12, quatro linhas sem campo de preço. PrecosReceita.tsx oferece o ajuste no editor, com seleção em caso de ambiguidade e aviso sobre o vínculo de estoque. ab_fichas.ts valida na transação o vínculo original, o escopo de restaurante do hotel, preço anterior, medida e cadastro escolhido. Mantém produtos incompatíveis e associa a linha a um produto compatível, ou cria cadastro na unidade de compra quando necessário. Sem movimentação de saldo, migração ou alteração de preços em massa. Conferir saldos e vínculos de compras antes de operar com um novo cadastro.
 
ReceitaDoPreparo.test.tsx inclui maminha, molho e ambiguidade. Análise sintática e execução local da lógica de preços e trecho transacional com dados simulados passaram, incluindo preço concorrente, vínculo alterado e cadastro ausente. Pendente backend/Dockerfile.abprecofix na Contabo, gravação e reabertura com dados de homologação, autorização operacional de promoção conforme protocolo e publicação. Nenhum preço de produção gravado. Reversão pela versão anterior da API e interface, preservando registros já salvos.
