# ESCALAS-OCUPACAO-PERIODO-20261217 • v1 • 17/12/2026

Branch: `feat/escalas-ocupacao-periodo-20261217`  
Base: `origin/main` @ `b3cc0b4110fd`  
Status: implementado e validado tecnicamente (build + testes). Homologação, aprovação e publicação pendentes.

## Objetivo

No modal **Equipe e demanda** da tela de Escalas, permitir ocupar vagas por data e horário:

- incluir um **extra** na data, com horário próprio;
- incluir um **colaborador** na data (inclusive em dia de folga, quando a regra permitir), com horário padrão ou específico;
- ajustar o horário de uma pessoa somente naquele dia;
- escolher **Dia inteiro** (padrão) ou **Período específico** (entrada/saída);
- abrir a **Agenda de trabalho do dia**;
- recalcular a cobertura sem recarregar a página.

## Implementação

- `artifacts/frontend/src/lib/escala-ab.ts`
  - novo campo opcional `staff[].overrides[YYYY-MM-DD]` com horário excepcional por data;
  - normalização de backup/estado preservando apenas datas e horários válidos;
  - `horarioStaffNoDia()` para obter o horário efetivo;
  - `cobertura()` passa a usar o horário efetivo e expõe os índices de origem das pessoas.
  - ao mudar o período, exceções do período anterior são descartadas.
- `artifacts/frontend/src/pages/hotelaria/HotelEscalas.tsx`
  - modal de cobertura ganhou ações `+ Extra`, `+ Colaborador`, `Ajustar horário` e `Agenda do dia`;
  - editor com data, turno/setor, contato do banco ou novo contato, entrada/saída e escopo dia/período;
  - agenda do dia lista fixos e extras com horários efetivos, pausa, status no período e atalho para a grade da escala;
  - retirada de extra/folga no dia e restauração do horário padrão;
  - as alterações ficam no rascunho local e seguem o botão **Salvar rascunho** já existente.
- `artifacts/frontend/src/lib/escala-ab.test.ts`
  - testes de cobertura com exceção por data e de normalização.
- `artifacts/frontend/src/pages/hotelaria/HotelEscalas.cobertura.test.tsx`
  - teste de interface: abre o modal, inclui extra em período específico, confirma a presença na cobertura e abre a Agenda do dia.

Backend: **sem alteração**. O estado da escala é persistido como JSON e o schema da rota `/hotelaria/escalas` preserva os campos aninhados de `staff`.

## Validação executada

| Comando | Resultado |
| --- | --- |
| `pnpm --dir artifacts/frontend exec vitest run src/lib/escala-ab.test.ts src/pages/hotelaria/HotelEscalas.cobertura.test.tsx` | **2 arquivos, 18 testes, 18 aprovados** |
| `pnpm --dir artifacts/frontend run build` | **EXIT 0**; Vite concluiu o bundle e `audit:bundle` passou em todos os limites monitorados |
| `pnpm --dir artifacts/frontend run typecheck` | **EXIT 2** por erros pré-existentes fora deste lote (por exemplo `Usuarios.tsx`, `AdminImprovements.tsx`, `AdminKnowledgeBaseInternal.tsx`, `PipelineOperacional.tsx`, `Deals.tsx`, `SiteGenerator.tsx`). O log completo não contém ocorrência de `HotelEscalas.tsx`, `escala-ab.ts` ou do novo teste. |
| Verificação de sintaxe dos arquivos alterados com esbuild | OK |

Observação: o repositório já chegava vermelho no `typecheck` global. O build de produção (gate real do Vite) passou. Nenhum erro do log pertence aos arquivos deste lote.

## Pendências e limitações reais

- **Homologação e publicação não executadas.** Falta commit, PR, merge na `main` e acompanhamento do auto-deploy da Contabo; sem isso a mudança não está em produção.
- **Teste manual em navegador/homologação** não executado nesta sessão.
- A visão por intervalo (Cobertura, modal e Agenda do dia) usa os horários efetivos. As contagens gerenciais por turno em **Extras** e **Sugerir equipe** continuam tratando uma alocação como uma vaga do turno; para um horário parcial, a leitura correta é a cobertura a cada 30 minutos.
- A ficha do colaborador e a grade nominal continuam exibindo o horário padrão mensal; a exceção do dia fica visível no modal de cobertura e na Agenda do dia.
- `typecheck` global permanece vermelho por causa de erros anteriores a este lote; não foram corrigidos fora do escopo.

## Próximo passo

Revisar o diff, abrir PR, executar smoke test em homologação e somente então promover. Rollback: reverter os commits deste branch.
