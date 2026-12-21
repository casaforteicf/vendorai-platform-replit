# RESTAURANTE-4230 · v1 · 20/12/2026

[PR #4230](https://github.com/casaforteicf/vendorai-platform-replit/pull/4230) em fix/restaurante-cmv-hospede-dia-20261220. Implementado sem validação integrada.

O painel usava a ocupação de um único dia para o CMV do mês. Agora a API usa pessoasDiaMes e compartilha com o Financeiro a divisão e o arredondamento. Nenhum lançamento é modificado. A qualidade do denominador depende das ocupações lançadas no período.

- artifacts/api-server/src/lib/ab/cmv.ts em b173eb521371e1c65f32b478c28391eca62bffb0
- artifacts/api-server/src/lib/ab/cmv.test.ts em e714e8febc16dfd2bb2fdc63b8fd5bb54142ef46
- artifacts/api-server/src/routes/ab_dashboard.ts em fefb1288cbd0b54ebee498912f5ff44b26f88918
- artifacts/api-server/src/routes/ab_financeiro.ts em fe862e1ca7994a099ea5d82f6a3662db0720c9a4

Node 24 com adaptador temporário node:test para a suíte de CMV, 12 de 12 passaram. Caso de controle com 3000 / (100 + 50) = 20. Testes também cobrem arredondamento, custo zero, CMV ausente e denominador zero. Sem teste integrado das rotas ou validação visual. Operador central deve sincronizar a referência da PR na Contabo e executar Vitest, tipos e build isolado. Homologação, aprovação, merge e publicação pendentes.