# AGENDA-4251 · Cardápios do dia v1
28/12/2026 · Codex · fix/agenda-layout-aprovado-2812 · PR #4251

Objetivo e escopo. Aplicar o layout aprovado AJ-Eventos-e-Cardapios.html. A programação passa a abrir antes dos controles de impressão, compras e matriz semanal. Usar a identificação do hotel em sessão. Mostrar resumo e cartões de horário, preço e público, editor com barra de ações fixa e formulários de edição. Os preços são do cardápio, sem sobrescrever catálogo nem gravar exemplos.

Mudanças em artifacts/frontend/src/pages/hotelaria/ab
- 41bf422515d88a3288ce7a41ca6c56252fff243b agenda-dia.css
- 376f1dacb7fe1575aea9b5431c61ddd59e3af056 AgendaCardapios.tsx
- 7d55ae6d0145eb93db87fa36880f9e0c7f5d7403 Calendario.tsx
- d54f68461e944868143e5ebd37797a70d753de3d AgendaCardapios.test.tsx

Validação local. Vitest em recorte React com rede simulada, 30/30 incluindo 3 cenários adicionais locais de consulta de agenda no PGlite, edição de preços e seleção para impressão. Comparação em Chromium com o mock e os mesmos dados de amostra. Editor isolado sem largura excedente e com rodapé visível em 320, 360, 390 e 430 px. Não valida o shell do hotel em produção nem o banco real.

Dependências e pendências. Sem alterações de API, banco ou implantação. A edição de eventos depende de /agenda-dia disponível e ab_cardapios.agenda_dia jsonb. Na ausência da coluna, manter aviso e acesso ao serviço original. Modelos protegidos continuam no fluxo de origem. Custos da agenda são estimativas com rascunhos. Conferir permissões, disponibilidade da migração, gravação e reabertura na conta autenticada, inclusive no Android.

Operador da Contabo não encontrou o objeto d54f6846 no clone isolado. Infraestrutura precisa sincronizar a PR antes de validar Dockerfile.revisao, tipos, build e bundle. Em rascunho, validação técnica completa, homologação, aprovação e publicação pendentes. Rollback por reversão da PR.
