# ABGRUPOS-4242 · 27/12/2026 · v1
Branch fix/ab-grupos-20261227 · PR #4242 · base c9496fa7c3f842ba1c83a532ab6b72c6c503626b
Responsável Codex. Edição dos grupos de apresentação no modelo semanal do serviço.
6ac83cd0 e c2def2b7 adicionam grupo_exibicao. 462286fc cria a rota PATCH /cardapios/matrizes/:id/grupo com permissão de escrita, bloqueio transacional e conferência de versão dos itens. 8fd78034 e 36456d72 conectam a edição ao serviço. c1741196 e be28a853 incluem testes e configuração de validação.

O grupo é definido pelos itens selecionados do modelo, na seção exibida. Mover todos para outro grupo esvazia o anterior. O tipo original continua orientando os cálculos. A origem permanece individual e o texto de compra do título legado deixa de determinar a leitura do grupo.

Simulações locais de callbacks de interface e da rota com dependências substituídas passaram para renomear, separar, mover, restaurar e bloquear versões desatualizadas e seleção incompleta. Sem validação real de banco ou autorização. Pendentes sincronização, Dockerfile.abgrupos, migração e homologação. Conferir 7 itens de Estufa, totais antes/depois, persistência, concorrência e isolamento. Verificar pré-requisitos da #4241 no ambiente. Aplicar SQL antes da API. Reversão pela versão anterior, mantendo a coluna opcional. Sem publicação ou edição de dados do hotel.
