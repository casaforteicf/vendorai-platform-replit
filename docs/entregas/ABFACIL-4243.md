# ABFACIL-4243 · v1 · 27/12/2026
Responsável Codex · feat/ab-cardapio-facil-20261227 · PR #4243 · base c9496fa7c.
Objetivo de simplificar o cardápio do serviço. Implementado sem homologação.
- 0c64687b PratosDoDia.tsx com busca, cópia do mesmo serviço sem repetir fichas e criação por porção com insumos em g ou kg. O catálogo persiste ao criar a ficha. Salvar o dia é uma segunda ação.
- 9c4117aa ServicoDialog.tsx com nome, porções, proteção de saída e salvamento do dia. Sem gravar no modelo semanal. Grupos semanais na PR #4242, independente.
- f6127bd3 CardapioDia.test.ts e e7889f1e PratosDoDia.test.tsx. f4244284 Dockerfile.abfacil.
- Conferidos os cinco arquivos no GitHub. Passaram 11 casos locais por Babel e assert e simulações de inclusão, cópia e criação com API e hooks substituídos. Mesclagem textual simulada com o editor de #4242 sem conflito.
- Pendente registro e validação isolada Contabo, Vitest, build, homologação, aprovação e publicação. Validar criar e reabrir no café, rateio 40/60, custo de 150 g a R$ 19/kg, telas estreitas, preservação da origem e do semanal, perfis e isolamento. Sem migração. Reverter frontend pela versão anterior. Fichas criadas permanecem no catálogo.
