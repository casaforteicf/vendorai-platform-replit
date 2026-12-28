# AGENDA-4247 · v1 · 27/12/2026
Codex · feat/aj-agenda-cardapios-dia-20261227 · PR #4247 · implementado com validação parcial.

Objetivo aprovado: programação editável do café ao jantar com eventos extras, grupos, cardápios por data e fichas por porção. A agenda lê os serviços ativos do hotel. Rascunhos e alternativas não entram na soma. Gravação explícita por administrador em transação com escopo do hotel. Preços exclusivos do cardápio. Fichas da data independentes, sem alterar as fichas originais. Modelo semanal, registros aprovados e importações sem equivalência em peso precisam de revisão na origem. O público de um evento é uma base de produção em adultos equivalentes.

## Arquivos e commits
- 1db784a69 lib/db/migrations/20261227_ab_agenda_dia.sql
- 36d9ef205 lib/db/src/schema/operations_ab.ts
- eba6794dc artifacts/api-server/src/routes/ab_cardapios.ts
- d9be0037d artifacts/api-server/src/lib/ab/necessidade-planejamento.ts
- 7a959c0c1 artifacts/frontend/src/pages/hotelaria/ab/agenda-dia.ts
- e993da338 artifacts/frontend/src/pages/hotelaria/ab/agenda-dia.css
- 11b9488f7 artifacts/frontend/src/pages/hotelaria/ab/AgendaCardapios.tsx
- 6481f1477 artifacts/frontend/src/pages/hotelaria/ab/Calendario.tsx
- e2689294b artifacts/frontend/src/pages/hotelaria/ab/ServicoDialog.tsx
- 66d5eb898 artifacts/frontend/src/pages/hotelaria/ab/BriffingPrint.tsx
- 1ba1d7a17 artifacts/frontend/src/pages/hotelaria/ab/agenda-dia.test.ts
- 133c633e7 artifacts/frontend/src/pages/hotelaria/ab/AgendaCardapios.test.tsx
- 8b3d0532d artifacts/api-server/src/lib/ab/agenda-planejamento.test.ts
- 4aec857e1 Dockerfile.agendadia

## Evidência
Comando local node check.cjs (adaptador temporário Babel/Node com assert e dependências simuladas). Sete cenários aprovados de lógica e planejamento. Duas recepções de 40 e 85 equivalentes com 150 g somam 18,75 kg. Simulação de componente com API substituída apresentou os cinco horários, adicionou evento e prato e confirmou R$ 117 para 40 × 150 g × R$ 19,50/kg. Conferência dos arquivos no GitHub. Não representa browser, banco ou homologação real.

## Próximos passos
Integrador Contabo deve registrar o SHA da PR, executar Dockerfile.agendadia e validar Vitest, build e tipagem. Aplicar migração aditiva de agenda_dia em banco isolado antes da nova API. Conferir edição e reabertura no celular, cópia de agenda, dois eventos, conflitos, preços pendentes, cálculo de compras, comprovantes, preservação dos menus anteriores e segregação entre hotéis. Verificar catálogo e confrontar os custos no briefing com relatórios antigos que usam preço global. Aprovação, merge e publicação pendentes. A migração precisa preceder qualquer atualização do servidor. Em reversão preservar coluna e dados e retornar às imagens anteriores. Nenhum deploy ou dado real alterado neste lote.
