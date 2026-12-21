# ARQDOR-4232 · v1 · 21/12/2026
[PR 4232](https://github.com/casaforteicf/vendorai-platform-replit/pull/4232) · fix/arqdor-teste-sem-data-20261221 · 6292d8446a7d811d4721dbe8d93bd194fbe5ed88

A compilação CMVTEST-4230 falhou no typecheck de vendor-brain, TS2790 em lib/vendor-brain/src/arqdor-concept-adapter.test.ts, linha 38. O teste agora cria uma cópia sem updatedAt e mantém as asserções de revisão. Sem alteração de código de produção. Este registro e o teste são os únicos arquivos da PR.

Os 12 casos passaram com Node 24 e adaptador temporário node:test. O operador da Contabo deve buscar a branch isolada validation/hotelaria-4228-4232 em 106088b549da045ae621955786ab96ae7a7b1f46 e executar backend/Dockerfile.hotel-validation. Essa árvore contém o código das PRs 4228 a 4232 para teste conjunto, sem finalidade de publicação. Typecheck, Vitest, build, homologação, aprovação, merge e publicação pendentes. Nenhum deploy realizado.