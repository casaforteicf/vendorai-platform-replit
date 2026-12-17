# AB-IA-ESCALA — Composição inteligente de equipe (IA + cenários + chat)

Atualização: 2026-12-17. **Versão 1.0.**
Autor: agente DSH.
Estado: **homologado e publicado em produção.**

---

## 1. Objetivo

Evoluir a composição de equipe da aba **Cobertura** (A&B/Escalas) para uma
camada de inteligência assistida, mantendo o motor determinístico como fonte
única de verdade para regras trabalhistas, cobertura e custos.

Escopo autorizado: **completo (A+B)** — painel de otimização com três
cenários, comparativo por setor, aplicação híbrida e chat híbrido (comandos
sugeridos + pergunta livre).

## 2. O que foi implementado

- Botão único **✨ Otimizar escala com IA** na aba **Cobertura**.
- Três cenários calculados pelo motor determinístico:
  - **Econômico** — prioriza trocas de folga e menor custo adicional.
  - **Balanceado** — limite mais rígido de dias consecutivos.
  - **Reforçado** — um profissional adicional por turno com demanda.
- Comparativo por setor com **Necessárias × Disponíveis × Faltam** em vermelho,
  sem compensar sobra de um setor com falta de outro.
- Custo adicional e custo total de extras no dia por cenário.
- Risco classificado (baixo/médio/alto) e cobertura percentual.
- Chat híbrido: comandos sugeridos e pergunta livre, com histórico curto.
- Simulação de ocupação pelo chat (ex.: “Simule uma ocupação de 250 hóspedes”), com metas recalculadas e bloqueio de aplicação durante a simulação.
- Resumo mensal de extras, custos e alertas de cobertura enviado à IA para responder perguntas de custo.
- Aplicação híbrida: por padrão a IA apenas propõe; a aplicação no rascunho
  exige habilitar a opção na sessão e confirmar.
- Validador no backend: a IA só pode recomendar um dos cenários recebidos ou
  “manter”; setores desconhecidos são descartados e a resposta é normalizada.
- Fallback determinístico quando a IA falha ou devolve resposta inválida.
- Rota `POST /api/tenants/:tenantId/hotelaria/escalas/ia/composicao` usando o
  `ai-gateway` existente (feature `intelligence_analysis`, cobrança de créditos).

## 3. Arquivos alterados

- `artifacts/api-server/src/routes/hotel_escalas_ia.ts` (novo)
- `artifacts/api-server/src/routes/index.ts`
- `artifacts/frontend/src/lib/escala-ab.ts`
- `artifacts/frontend/src/lib/escala-ia.ts` (novo)
- `artifacts/frontend/src/lib/escala-ab-cenarios.test.ts` (novo)
- `artifacts/api-server/src/__tests__/hotel-escalas-ia.route.test.ts` (novo)
- `artifacts/frontend/src/pages/hotelaria/HotelEscalas.tsx`
- `artifacts/frontend/src/pages/hotelaria/escala-ia/PlanejarEquipeIA.tsx` (novo)

## 4. Branch e commit

- Branch: `feat/ia-escala-inteligente-20261217`
- PR: [#4219](https://github.com/casaforteicf/vendorai-platform-replit/pull/4219)
- Commits da branch: `20d31be04` (implementação), `8d8b28203` (registro), `46989aa57` (testes de rota), `8c6571638` (extras por cenário e recomendação distinguível), `e6360d3ec` (fallback para cenário inexistente), `71f0a51f5` (simulação de ocupação e resumo mensal), `cc4f1b254` (correção de tipagem das ações), `d8a53833c` (pergunta sugerida de custos do mês).
- Merge squash do PR #4219 na main: `6634cd2d9`.
- Working tree isolado a partir de `origin/main` (`b3cc0b411`); antes do merge, a main avançou com #4218 (`dabbd54ee`), que foi integrado e revalidado.

## 5. Validações executadas

| Validação | Resultado | Evidência |
|---|---|---|
| Backend `tsc -p tsconfig.launch-ci.json --noEmit` | **EXIT 0** | executado em `artifacts/api-server` |
| Backend `node ./build.mjs` | **EXIT 0** | bundle gerado |
| Frontend `vite build --config vite.config.ts` | **EXIT 0** | bundle produzido |
| Frontend Vitest — cenários e simulação | **5 testes passaram** | `src/lib/escala-ab-cenarios.test.ts` |
| Backend Vitest — rota de IA | **6 testes passaram** | `src/__tests__/hotel-escalas-ia.route.test.ts` (auth, validação, fallback e créditos) |
| Frontend `tsc -p tsconfig.json --noEmit` | **EXIT 2 (pré-existente)** | 1.667 linhas de erros fora deste lote (ex.: `TS6305`, `toast`, `ConceptWebGLScene`). Nenhum erro nos arquivos deste lote após corrigir a tipagem das ações. |
| Testes após integrar #4218 | **23/23** | `escala-ab.test.ts` (17), `escala-ab-cenarios.test.ts` (5), `HotelEscalas.cobertura.test.tsx` (1) |
| Deploy backend Contabo | **OK** | `last-status`: `20261217-125201 imagem=vendorai-api:main-6634cd2d9 commit=6634cd2d9...`; homologação e produção com healthcheck 200 |
| Deploy frontend Contabo | **OK** | `last-frontend-status`: `20261217-130001 frontend=6634cd2d9...`; bundle publicado contém os novos textos |
| Rota em homologação e produção | **401** (autenticação exigida) | POST sem token em `/api/tenants/smoke/hotelaria/escalas/ia/composicao` → 401, sem 404 |

## 6. Publicação

- PR #4219 mergeado na `main` em squash: `6634cd2d9`.
- Backend: homologação e produção no commit `6634cd2d9` (healthcheck 200 nos dois).
- Frontend: release `6634cd2d9` publicado; `current` aponta para `releases/6634cd2d9...`.
- O bundle `HotelEscalas-local-*.js` publicado contém “Otimizar escala com IA”, “Composição inteligente” e “Simule uma ocupação de 250 hóspedes”.

## 7. Pendências reais

- A chamada real de IA em homologação não foi exercitada porque os tenants de homologação estão sem créditos/BYOK. O contrato da rota, o validador e o fallback estão cobertos por testes unitários; a produção mantém `OPENAI_API_KEY` no container e o consumo continua sujeito a créditos/BYOK do tenant.
- A otimização automática é diária. O chat responde perguntas do mês com resumo/custos e alertas, mas ainda não reorganiza o mês inteiro com um clique.
- Nenhuma chamada real de IA foi feita contra a produção neste lote (para não consumir créditos ou dados reais sem autorização específica).

## 8. Regras preservadas

- O motor determinístico continua validando folgas, jornada, domingos,
  cobertura e restrições antes de propor qualquer alteração.
- A IA não cria ações operacionais: apenas escolhe e explica cenários já
  calculados.
- Nenhuma alteração é aplicada automaticamente; a aplicação exige confirmação
  e ocorre apenas em rascunho editável.
