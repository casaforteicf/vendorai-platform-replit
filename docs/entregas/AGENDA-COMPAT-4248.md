# AGENDA-COMPAT-4248 · 27/12/2026 · v1
Codex · fix/ab-agenda-compat-20261227 · PR #4248 após merge #4247 d7c541855.

Manter a leitura anterior de cardápios e compras durante a implantação parcial. Consulta condicional de agenda_dia, detecção de disponibilidade e bloqueio de gravação se a coluna estiver ausente. Sem executar DDL. A migração da #4247 continua necessária para a agenda nova. Conferir a estratégia do schema na próxima geração de migrações para preservar a coluna gerenciada por SQL.

- 0d901cd1e lib/db/src/schema/operations_ab.ts
- 3f394c70e artifacts/api-server/src/routes/ab_cardapios.ts
- 2785bf47e artifacts/api-server/src/lib/ab/necessidade-planejamento.ts
- 949d3debe artifacts/frontend/src/pages/hotelaria/ab/AgendaCardapios.tsx
- b87efc452 artifacts/frontend/src/pages/hotelaria/ab/AgendaCardapios.test.tsx
- ebec6b60c artifacts/api-server/src/lib/ab/agenda-coluna.ts

Execução local de node check.cjs com Babel, assert e dependências simuladas. 7 testes de lógica e simulação da tela passaram. Conferência dos arquivos no GitHub. Pendente Vitest, SQL e tipagem reais, build completo e homologação do integrador na Contabo antes e depois da migração. Validar também como usuário sem acesso de gravação, confirmar 503 sem coluna, persistência e reabertura com coluna. Sem aprovação, merge ou publicação deste ajuste. Se necessário, retornar à imagem anterior à #4247, preservando dados.