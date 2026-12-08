# MKT-PRODUZIR-ANTES-APROVAR-2 — produzir a peça antes de aprovar (de verdade)

Identificador: **MKT-PRODUZIR-ANTES-APROVAR-2** · versão 1 · data: 2026-12-08
Branch: `fix/mkt-produzir-antes-aprovar` (base `origin/main` `416b02c0f`)
Estado: **implementado e validado tecnicamente** (testes + tsc + build da API + Vite build) · PR **#4096**

## 1. Origem (prints do solicitante)

Dois prints da aba **Gerador → Conteúdos do plano** mostram o mesmo beco sem saída:

1. No editor da ação “Página institucional/produto” (tipo `site`), o botão **Produzir a peça**
   existe e está habilitado, mas ao clicar aparece o toast vermelho
   **“Esta ação ainda precisa ser aprovada no lote atual”**.
2. No topo, aviso **“O Plano de Mídia ainda está em revisão”** com o erro
   “O plano de mídia precisa estar completo em campanhas e canais antes da aprovação”.
   Ou seja: o plano não aprova, e sem plano aprovado nada produz.

O lote anterior (`MKT-GERAR-ANTES-APROVAR`, #3921) já havia definido o fluxo correto
(**gerar → ver → aprovar a peça**), mas sobraram três travas do modelo antigo.

## 2. Causas encontradas (código em `origin/main`)

| # | Sintoma | Causa |
|---|---|---|
| 1 | “Produzir a peça” recusa item `planejado` | `openExecutor` só aceitava `aprovado`/`gerado`. O backend (`/content-calendar/:id/iniciar-producao`) **já aceitava** `planejado`. |
| 2 | “Gerar material” não funcionava | O botão chamava `generateItem`, função **inexistente** no arquivo (a real é `generateDirectItem`) — ReferenceError em tempo de execução. O `vite build` não pega isso porque só falha no clique. |
| 3 | Geração individual exigia plano aprovado | `generateDirectItem`, “Gerar material” e “Aprovar briefing” tinham trava por `statusPlanejamento === "aprovado"`. |
| 4 | Aprovação do plano impossível (beco sem saída) | `hasRequiredMultichannelCoverage` exigia **4 famílias fixas** de canal (busca + Meta Ads + WhatsApp/e-mail + site/blog). Plano legítimo só com Meta Ads + Instagram + site era recusado com mensagem genérica, e a produção dependia da aprovação. |

## 3. Mudanças

### 3.1 Produção não depende mais da aprovação do plano/peça

- `openExecutor` aceita `planejado`, `aprovado` e `gerado` (espelha o backend) e explica o
  bloqueio real nos demais status (`processando`, `publicado`, `recusado`, `pulado`).
- `generateDirectItem` não retorna mais erro quando o plano está em revisão; avisa que a peça
  usa o briefing atual e que a aprovação do plano libera o lote/publicação.
- Botões **Gerar material** e **Aprovar briefing** ficam habilitados sem plano aprovado.
- Corrigido `generateItem` → `generateDirectItem` (bug de runtime).
- Lote (“Gerar conteúdos”, “Gerar próximo lote”, produção automática) **continua** exigindo o
  plano aprovado — é o único ponto em que a aprovação da direção ainda é pré-requisito.
- Na visão de campanha do Gerador, os atalhos **Conteúdo, Anúncios, Site/LP, Vídeo e
  WhatsApp/E-mail** não ficam mais desabilitados enquanto o plano está em revisão (antes o
  solicitante não conseguia nem abrir o produtor).

### 3.2 Aprovação do plano com critério real e erro acionável

Novo módulo `artifacts/api-server/src/lib/media-plan-approval.ts`:

- exige ao menos 1 campanha;
- exige, por campanha, ao menos 1 canal e ao menos 1 material previsto por canal;
- devolve `issues[]` com campanha, canal e o que falta (não mais mensagem genérica);
- a resposta 422 traz `error` (resumo) + `issues` (lista), consumidos pela fila e por `PlanoMidia`;
- mantém `hasRequiredMultichannelCoverage` apenas na rota legada de enriquecimento de plano,
  onde a checagem faz sentido.

## 4. Arquivos alterados

| Arquivo | Mudança |
|---|---|
| `artifacts/api-server/src/lib/media-plan-approval.ts` (novo) | validação de aprovação acionável |
| `artifacts/api-server/src/lib/media-plan-approval.test.ts` (novo) | 5 testes |
| `artifacts/api-server/src/routes/media_plan.ts` | usa a nova validação no `PATCH ... aprovar` |
| `artifacts/frontend/src/lib/marketing/piece-production.ts` (novo) | status produzíveis + motivo do bloqueio |
| `artifacts/frontend/src/lib/marketing/piece-production.test.ts` (novo) | 3 testes |
| `artifacts/frontend/src/components/marketing/ContentProductionQueue.tsx` | remove travas, corrige `generateItem`, textos |
| `artifacts/frontend/src/pages/PlanoMidia.tsx` | mostra `issues` da aprovação |
| `artifacts/frontend/src/pages/ContentHub.tsx` | atalhos de campanha liberados sem plano aprovado |

## 5. Validação executada

| Verificação | Comando | Resultado |
|---|---|---|
| Testes da validação de aprovação | `npx vitest run src/lib/media-plan-approval.test.ts` (em `artifacts/api-server`) | **5/5 passed** |
| Testes da produção da peça | `npx vitest run src/lib/marketing/piece-production.test.ts` (em `artifacts/frontend`) | **3/3 passed** |
| Typecheck da API | `../../node_modules/.bin/tsc -p tsconfig.launch-ci.json --noEmit` | **EXIT 0** |
| Build da API (gate real) | `node ./build.mjs` | **EXIT 0** |
| Build do frontend | `npx vite build --config vite.config.ts` | **EXIT 0** (1m46s) |
| Revalidação no resultado do merge com `origin/main` `98179eef0` | tsc + `node build.mjs` + `vite build` | **EXIT 0** nos três |

Observação: `tsc -p tsconfig.json` do frontend não está limpo em `main` (TS6305 de project
references não buildadas e erros antigos em telas não relacionadas). O gate do frontend segue
sendo o `vite build`, que passou sem erro.

## 6. Homologação e publicação

- Homologação na Contabo: **pendente** (PR #4096, commit `8b0532751`).
- Merge/deploy em produção: **pendente** (exige autorização e promoção, não é efeito de push).
- Nada foi mergeado ou publicado por este lote.

## 7. Pendências e próximo passo

1. PR **#4096** aberto — aguardando revisão.
2. Homologar em ambiente isolado: gerar peça de um item `site` planejado, aprovar plano com
   campanha incompleta (deve listar o canal) e depois completar/aprovar.
3. Após homologação aprovada, promover conforme processo padrão.

## 8. Impacto / dependências

- Marketing apenas (fila de produção + página do plano). Nenhuma mudança de schema.
- O fluxo de lote e a publicação automática permanecem atrás da aprovação do plano.
- Planos já aprovados não são afetados; planos em revisão deixam de travar a produção individual.
