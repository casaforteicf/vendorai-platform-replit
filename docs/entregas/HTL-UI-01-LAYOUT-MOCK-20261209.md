# HTL-UI-01 — Layout unificado da Hotelaria baseado no mockup

- **Versão:** 1.0
- **Atualizado em:** 2026-12-09
- **Branch:** `feat/hotelaria-mockup-layout`
- **Estado:** implementado, sem validação técnica
- **Homologação/publicação:** não executadas

## Objetivo

Aplicar a estrutura visual do mockup à entrada da Hotelaria, ao Restaurante e às
telas operacionais existentes, preservando os dados e as ações que cada tela já
consome da API.

## Alterações

- Criado um shell responsivo de Hotelaria com navegação lateral escura em desktop
  e navegação compacta em telas menores.
- A navegação reúne Hospedagem, Diárias, Restaurante, Escalas e Manutenção. No
  Restaurante, apresenta Operação, Planejamento, Compras, Estoque, Custos,
  Cadastros e Configurações com os links já existentes.
- Aplicado o shell às rotas atuais `/hotelaria/*`, incluindo aliases legados,
  sem retirar esses caminhos.
- `/hotelaria/restaurante` passa a abrir o painel operacional, com os serviços e
  dados vivos; `/hotelaria/restaurante/calendario` continua abrindo o calendário.
- Cabeçalhos das telas de A&B passam a seguir o tratamento visual do mockup.
- Nenhuma ação demonstrativa ou dado fictício do HTML do mockup foi incorporada.

## Arquivos

- `artifacts/frontend/src/AppLegacy.tsx`
- `artifacts/frontend/src/components/ab/AbPage.tsx`
- `artifacts/frontend/src/pages/hotelaria/HotelariaLayoutContext.ts`
- `artifacts/frontend/src/pages/hotelaria/HotelariaShell.tsx`
- `artifacts/frontend/src/pages/hotelaria/HotelariaSidebar.tsx`
- `artifacts/frontend/src/pages/hotelaria/HotelDashboard.tsx`
- `artifacts/frontend/src/pages/hotelaria/HotelSectorNav.tsx`
- `artifacts/frontend/src/pages/hotelaria/RestaurantDashboard.tsx`
- `artifacts/frontend/src/pages/hotelaria/RestaurantModulesNav.tsx`

## Validação e próximos passos

- `git diff --check`: concluído sem apontamentos.
- Testes automatizados, typecheck, build visual e homologação: pendentes.
- Merge e deploy: pendentes; este lote não altera produção.
- Próximo passo: revisão do PR, executar os gates técnicos e validar a aparência
  em navegador com acesso aos dados do tenant antes da publicação.
