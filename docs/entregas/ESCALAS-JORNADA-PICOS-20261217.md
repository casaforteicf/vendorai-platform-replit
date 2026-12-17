# ESCALAS-JORNADA-PICOS-20261217 • v1 • 17/12/2026

Branch: `feat/escalas-jornada-picos-20261217`  
Base: `origin/main` @ `6634cd2d9`  
Status: implementado e validado tecnicamente (build + testes). PR, homologação e publicação pendentes no momento do commit.

## Objetivo

Inserir um motor de planejamento de horários que reorganize a escala existente para se aproximar da demanda:

- considera a **demanda por faixa** (metas atuais de ocupação/matriz) e os **picos**;
- respeita o **número necessário por turno** definido nas metas atuais;
- reduz o **tempo sem cobertura** e a **falta simultânea** nos picos;
- depois, reduz o excesso de equipe;
- se necessário, desloca **entrada, intervalo e saída**;
- não altera dias de folga, faltas, metas, extras, jornada líquida nem duração do intervalo.

## O que foi implementado

- Motor determinístico `otimizarJornadaDia()` / `otimizarJornadaPeriodo()`:
  - busca local por turnos e intervalos;
  - deslocamento máximo de 3 horas por pessoa, em passos de 30 minutos;
  - preserva a jornada líquida e a duração do intervalo;
  - usa grade de 10 minutos para a busca e confirma o resultado com a cobertura exata de 30 minutos;
  - só devolve a proposta se a cobertura exata melhorar;
  - limite de 80 iterações por dia;
  - prioriza minutos-pessoa sem cobertura, depois falta simultânea (soma dos quadrados) e depois excesso.
- Nova seção **Pensar escala · horários e picos** na aba **Cobertura**:
  - botão para otimizar o dia selecionado;
  - botão para otimizar de hoje até o fim do mês (ou o mês inteiro, se for um período futuro);
  - resumo antes/depois de tempo sem cobertura, pico de falta, cobertura da demanda e quantidade de ajustes;
  - tabela por setor e lista de ajustes com entrada, intervalo e saída antes/depois;
  - aplicação somente com confirmação, ao rascunho local;
  - bloqueio de aplicação em escala aprovada/publicada ou com conflito de versão.
- Botão **Pensar escala** no cabeçalho:
  - leva para a aba Cobertura, seleciona o primeiro dia futuro e dispara a análise do restante do mês.
- Escala nominal, ficha do colaborador e impressão:
  - dias com horário excepcional aparecem como `T*`;
  - o título da célula e a ficha mostram o horário efetivo daquele dia;
  - `htmlEscala` e `htmlCompleta` incluem o quadro **Ajustes de horário por data** quando há exceções;
  - a legenda explica `T*`.

## Arquivos alterados

- `artifacts/frontend/src/lib/escala-jornada.ts` (novo)
- `artifacts/frontend/src/lib/escala-jornada.test.ts` (novo)
- `artifacts/frontend/src/pages/hotelaria/escala-jornada/PlanejarJornada.tsx` (novo)
- `artifacts/frontend/src/pages/hotelaria/escala-jornada/PlanejarJornada.test.tsx` (novo)
- `artifacts/frontend/src/pages/hotelaria/HotelEscalas.tsx`
- `artifacts/frontend/src/lib/escala-print.ts`
- `artifacts/frontend/src/lib/escala-print.test.ts`

Backend: não alterado. O estado continua sendo persistido como JSON na rota existente de escalas, que preserva `staff[].overrides`.

## Validação executada

| Comando | Resultado |
| --- | --- |
| `pnpm --dir artifacts/frontend exec vitest run src/lib/escala-ab.test.ts src/lib/escala-ab-cenarios.test.ts src/lib/escala-jornada.test.ts src/lib/escala-print.test.ts src/lib/escala-xlsx.test.ts src/pages/hotelaria/HotelEscalas.cobertura.test.tsx src/pages/hotelaria/escala-jornada/PlanejarJornada.test.tsx` | **7 arquivos, 45 testes aprovados** |
| `pnpm --dir artifacts/frontend run build` | **EXIT 0**, Vite build e orçamento de bundle aprovados |
| `pnpm --dir artifacts/frontend run typecheck` | vermelho por erros pré-existentes fora deste lote; o log não contém `HotelEscalas.tsx`, `escala-jornada.ts` nem os testes novos |
| Benchmark sintético com 39 colaboradores e 31 dias | cerca de **0,3 s** para gerar todo o período no ambiente local |

## Limitações e decisões de escopo

- A jornada líquida e a duração do intervalo são preservadas: o motor desloca blocos, não cria horas extras nem aumenta/diminui jornada contratada.
- O número necessário por turno continua vindo das metas atuais de ocupação/matriz. O motor não inventa headcount nem altera metas.
- O motor não troca folgas, não cria faltas e não aloca extras. Isso continua na **Composição inteligente** já existente; a lacuna que restar depois dos ajustes de horário pode ser tratada lá.
- A busca usa grade de 10 minutos; os números finais de antes/depois usam a cobertura exata por faixa de 30 minutos e o resultado só é aceito se a cobertura exata melhorar.
- Ajustes manuais existentes no dia são usados como ponto de partida e podem ser alterados na proposta; a lista mostra o antes/depois para revisão.

## Pendências reais

- Revisão e aprovação do PR deste lote.
- Homologação em navegador na Contabo (aplicar um dia, conferir Cobertura, Escala nominal, ficha e impressão).
- Promoção para produção conforme o fluxo de releases.
- Validar o tempo de resposta percebido do botão de mês no navegador da Contabo, já que o cálculo é feito no cliente.

## Próximo passo

Abrir PR, revisar o diff, executar smoke test em homologação e então promover. Rollback: reverter os commits deste branch.
