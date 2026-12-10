# HTL-UI-01 — Layout unificado da Hotelaria baseado no mockup

- **Versão:** 1.1
- **Atualizado em:** 2026-12-10
- **Branch de correção visual:** `fix/hotelaria-layout-mock-aprovado-20261210`
- **Estado:** correção visual implementada em PR; validação e publicação da correção pendentes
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
  Cadastros e Configurações com os links já existentes, incluindo as rotas de
  importação de ocupação e receita.
- Aplicado o shell às rotas atuais `/hotelaria/*`, incluindo aliases legados,
  sem retirar esses caminhos.
- `/hotelaria/restaurante` passa a abrir o painel operacional, com os serviços e
  dados vivos; `/hotelaria/restaurante/calendario` continua abrindo o calendário.
- Cabeçalhos das telas de A&B passam a seguir o tratamento visual do mockup.
- Nenhuma ação demonstrativa ou dado fictício do HTML do mockup foi incorporada.

## Arquivos

- `artifacts/frontend/src/AppLegacy.tsx`
- `artifacts/frontend/src/components/ab/AbPage.tsx`
- `artifacts/frontend/src/components/layout/SidebarLayoutLegacy.tsx`
- `artifacts/frontend/src/pages/hotelaria/HotelariaLayoutContext.ts`
- `artifacts/frontend/src/pages/hotelaria/HotelariaShell.tsx`
- `artifacts/frontend/src/pages/hotelaria/HotelariaSidebar.tsx`
- `artifacts/frontend/src/pages/hotelaria/HotelDashboard.tsx`
- `artifacts/frontend/src/pages/hotelaria/HotelSectorNav.tsx`
- `artifacts/frontend/src/pages/hotelaria/RestaurantDashboard.tsx`
- `artifacts/frontend/src/pages/hotelaria/RestaurantModulesNav.tsx`

## Validação e próximos passos

- `git diff --check`: concluído sem apontamentos.
- Testes focados da navegação e do dashboard: **9/9 passaram**.
- Build Vite do frontend: **exit 0**; houve avisos de source maps e de chunks
  maiores que 500 kB.
- Typecheck global: **exit 1**, com cerca de 1.000 erros de repositório, entre
  eles saídas `dist` ausentes de `api-client-react` e erros em áreas sem relação
  com este lote. Nenhum erro foi apontado nos novos componentes do layout ou no
  arquivo de navegação alterado; `AppLegacy.tsx` apresenta erros preexistentes
  em linhas fora do trecho alterado.
- Executor remoto Contabo: solicitado para PR #4151, SHA
  `bb7b3fed0f2f14f838433fff076222a6c79872c4`; recusado por
  `OPERATOR_POLICY_MISSING`. O preflight no host compartilhado também foi
  bloqueado pela revisão automática por escopo/efeitos não especificados.
- Homologação visual na Contabo: pendente; a execução remota autorizada não está
  disponível nesta sessão.
- O PR #4151 foi mesclado em `main`; a inspeção da tela ativa mostrou que a
  composição ainda mantinha o menu global do Vendor.ai junto ao menu da Hotelaria.
- A correção abaixo está em um novo PR; ela não altera produção até ser mesclada
  e publicada.

## Correção após inspeção da tela ativa (10/12/2026)

A conferência em `/hotelaria/restaurante` confirmou a diferença em relação ao mockup:
o menu global do Vendor.ai aparecia junto ao menu da Hotelaria, o conteúdo ficava
estreito e centralizado, faltava a barra superior do mockup e a paleta herdava o
laranja/roxo do sistema global.

A correção em andamento:
- oculta o menu global somente nas rotas `/hotelaria/*`, mantendo-o nos demais
  módulos;
- usa uma única navegação da Hotelaria, com marca AJ, unidade ativa e os links
  detalhados de A&B;
- acrescenta a barra superior com breadcrumb, busca funcional por telas e acesso
  aos alertas;
- aplica a paleta verde e neutra aprovada, amplia a área de trabalho e mantém a
  navegação compacta em dispositivos menores;
- preserva as páginas, os dados reais e os fluxos existentes.

Validação desta correção: ainda pendente. O checkout anterior foi removido da
área de trabalho; por isso esta revisão foi preparada na branch de correção e
não foi compilada nem testada localmente nesta sessão. Sem alterações diretas na
produção.
