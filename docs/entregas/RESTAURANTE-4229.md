# RESTAURANTE-4229 · v1 · 20/12/2026

[PR #4229](https://github.com/casaforteicf/vendorai-platform-replit/pull/4229) em fix/restaurante-ocupacao-pendente-20261220. Implementado sem validação técnica na Contabo.

## Escopo
Distinguir dados ausentes de zero no painel, resumo diário e seleção semanal. Identificar totais parciais de atendimentos. Sem alterar dados, API, equivalência infantil ou cardápios.

- artifacts/frontend/src/pages/hotelaria/ab/resumoRestaurante.ts em 9e93dcccd996fea193dc6a68ece3d623b7578f35
- artifacts/frontend/src/pages/hotelaria/ab/resumoRestaurante.test.ts em fc4c1f6415ac10749746fe62b90d40e53cec0501
- artifacts/frontend/src/pages/hotelaria/ab/Calendario.tsx em 943e594aa3262fe7f673abc5f32b7163fc206bb6
- artifacts/frontend/src/pages/hotelaria/RestaurantDashboard.tsx em e84d3803ac5d012b52eb4086658f20359a3d159d

## Verificação
Node 24.24 com adaptador local node:test e assert para os três testes do resumo. Três passaram, cobrindo ausência, zero, ocupação completa e previsão parcial. Acesso ao restaurante direcionado ao login. Contabo retornou LOT_NOT_REGISTERED, BUILD=BLOCKED e PRODUCTION=untouched. Operador central deve registrar e alocar o lote para Vitest, tipos e build isolado. Pendentes validação visual autenticada, homologação, aprovação, merge e publicação.