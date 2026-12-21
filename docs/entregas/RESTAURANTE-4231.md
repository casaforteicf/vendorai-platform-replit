# RESTAURANTE-4231 · versão 1 · 20/12/2026

[PR #4231](https://github.com/casaforteicf/vendorai-platform-replit/pull/4231) em fix/restaurante-saldos-compras-20261220. Implementado sem validação integrada.

O resumo de chegadas das ordens de compra agora separa gramas, mililitros e unidades. Pedidos sem saldo saem da previsão. Sem alterações na API, no estoque, nos recebimentos ou nos registros.

- artifacts/frontend/src/pages/hotelaria/ab/resumoEntrega.ts em 799267a7903aaf515b94546223565792786da9ed
- artifacts/frontend/src/pages/hotelaria/ab/resumoEntrega.test.ts em d7b089b3ef8a3bb325fe29fad1aa51cac1199865
- artifacts/frontend/src/pages/hotelaria/ab/OrdensCompra.tsx em be5a1fd5cd9553ec9a1e57313aa4f6883ddeb22d

Node 24 com adaptador temporário node:test para os testes do resumo. Três de três passaram. Pedido misto com quatro itens pendentes resultou em 600 g, 250 ml e 2 un. Verificados também decimais, entrega concluída e saldo não positivo. A sessão automatizada não tem acesso aos dados de A&B. Operador central deve sincronizar a referência na Contabo e executar testes do frontend, tipos e build. Pendentes validação visual com sessão humana, homologação, aprovação, merge e publicação.