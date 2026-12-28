# ABFINAL-4252 · Agenda e compras · v1

28/12/2026 · Codex · [PR 4252](https://github.com/casaforteicf/vendorai-platform-replit/pull/4252) · fix/ab-fechamento-agenda-2812
Versão funcional ec9bd34662abfd25557064bfc1979a540e873c11. Em desenvolvimento, sem homologação ou publicação.

## Escopo e dependências

O calendário expõe os eventos ativos de cada serviço com identificador, horário, nome e público próprio. A revisão envia a mesma seleção à API e à impressão. A consulta por serviço permanece disponível. O refeitório noturno é aceito. O briefing abre o evento pela data e pelo identificador. A revisão preserva as escolhas na entrada do histórico e distingue hotel e usuário.

O editor protege o formulário ao voltar e guarda na aba a última edição aplicada, sem publicação automática. Dados digitados antes de aplicar não são recuperáveis após fechar a aba. Se a versão mudou, só oferece recuperar como novo rascunho. A estimativa separa rascunhos, informa a exclusão dos custos do editor anterior e sinaliza preços zerados, exceto água explícita. Mantém g por porção e R$/kg.

## Evidências locais

- Vitest com React e jsdom, rede simulada. 32 casos das cinco suítes do frontend e 2 verificações locais adicionais da auditoria, todos aprovados.
- Vitest com dependências de banco isoladas. 10 casos aprovados de agenda e necessidade, incluindo estoque, rateio e itens comprados.
- PGlite com tabelas reduzidas e dados sintéticos. Consulta anterior à coluna, migração de agenda aplicada duas vezes, rascunho ausente da compra. Para 150 g por porção, 40 e 85 equivalentes geraram 6000 e 12750 g separadamente e 18750 g juntos.
- Cinco verificações locais da rota com transação e autorização simuladas. Refeitório noturno e evento válido 200, evento ausente 409, identificador inválido 422, acesso recusado 403.
- Leitura de cada arquivo após commit. Nenhum workflow observado para 21ecad6c ao consultar. O registro na Contabo não encontrou esse objeto Git. O pedido alternativo aceita somente pares AGENT e LOT numerados. Nenhuma identidade emprestada.

## Pendências de aceite e riscos

Disponibilizar a referência da PR no clone de validação da Contabo e registrar o SHA final com Dockerfile.revisao. Executar checagem de tipos, build, auditoria e homologação. Testar com usuário autorizado AJ em celular e desktop, da criação e reabertura de cada serviço à cotação e impressão. Comparar com o mock aprovado. Incluir fichas antigas protegidas, erros de servidor, concorrência de edições, virada de data e isolamento de hotel. Conferir custos no estoque e no financeiro. A validação local não comprova essas etapas. Não há alteração de esquema adicional neste lote.

Publicar API e interface em conjunto após aceite. Para reverter, restaurar a imagem anterior de ambos, sem remover colunas nem dados. Escalas de colaboradores ficam fora deste lote da agenda A&B.

## Arquivos e últimos commits
- 9b066c0c1c · artifacts/api-server/src/routes/ab_necessidade_selecao.ts
- 8e4462df28 · artifacts/api-server/src/routes/ab_dashboard.ts
- 2a6e72e070 · artifacts/api-server/src/lib/ab/necessidade-planejamento.ts
- 58be0f6266 · artifacts/api-server/src/lib/ab/agenda-planejamento.test.ts
- 0e198921e1 · artifacts/frontend/src/pages/hotelaria/ab/AgendaCardapios.tsx
- 210f23447d · artifacts/frontend/src/pages/hotelaria/ab/agenda-dia.ts
- bcf431b8ac · artifacts/frontend/src/pages/hotelaria/ab/Calendario.tsx
- 799dd8978a · artifacts/frontend/src/pages/hotelaria/ab/RevisaoSelecao.tsx
- e29825c9e2 · artifacts/frontend/src/pages/hotelaria/ab/RevisaoSelecao.test.tsx
- 396214b6ca · artifacts/frontend/src/pages/hotelaria/ab/BriffingPrint.tsx
- ec9bd34662 · artifacts/frontend/src/pages/hotelaria/ab/AgendaCardapios.test.tsx
- c1fb8b68b1 · artifacts/frontend/src/pages/hotelaria/ab/AbPlanejamento.tsx
- 21ecad6c65 · artifacts/frontend/src/pages/hotelaria/ab/PlanejamentoMensal.tsx

## Revisão v2 · 28/12/2026

Codex · AgendaCardapios.tsx f8b40a3f, AgendaCardapios.test.tsx 747ce0fb e Calendario.tsx 90e7af4783b21d33f803fde6b595653c651c3ea5. A agenda distingue serviços sem cardápio de rascunhos, identifica a ação de criar evento, sinaliza repetição de nome e hora e recupera a troca de data na aba de origem. A ocupação e os dias da semana ficam recolhidos. Impressão e compras seguem acessíveis.

Foram aprovados 35 testes locais de interface e funções associadas, incluindo os dois casos de auditoria, além de 10 testes do motor de compras. Foram repetidos os cinco casos da rota e o exercício com PGlite. Comparação do protótipo AJ-Eventos-e-Cardapios com o componente isolado no Chromium em 375 px. Abertura dos cinco serviços, montagem de ceia, gravação de rascunho, recarga, troca de preço de R$ 19/kg para R$ 20/kg, ativação e reabertura com armazenamento simulado. O custo de 12,75 kg passou de R$ 242,25 a R$ 255,00. Editor sem transbordamento horizontal em 320, 375, 414 e 1280 px. O teste local não inclui a navegação global, o CSS completo nem o banco do hotel.

Em homologação e produção foi observada a versão 80241fed8. O registro da v1 continuou sem encontrar o commit no clone da Contabo. A consulta do navegador de homologação indicou VENDI_HOMOLOG_API_BASE ausente. Necessário sincronizar a referência da PR 4252 no clone autorizado e validar o SHA final. Permanecem os critérios de aceite e o rollback acima.
