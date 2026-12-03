# Lote MKT-30D · registro mestre

Identificador: **MKT-30D** · versão 1 · atualizado em 2026-12-03
Objetivo: fechar os quatro itens do bloco de 30 dias do diagnóstico
(`MKT-DIAGNOSTICO-20261203.md` e `MKT-CRIACAO-DEV-20261203.md`).

## Escopo autorizado

1. Brief criativo com provas, objeções e diferencial.
2. Bloquear geração sem insumo mínimo.
3. Unificar os dois caminhos de geração.
4. Alinhar UI ↔ backend (estados "planned" falsos).
5. Voz da marca (regras + exemplos).

## Situação

| Item | Estado | Evidência |
|---|---|---|
| 1. Brief criativo | **implementado e validado tecnicamente** | PR #3988 · `8c2bd4120` · `build.mjs` EXIT 0 · `vite build` EXIT 0 |
| 3. Caminho único de copy + arte pela campanha | **implementado e validado tecnicamente** | PR #3989 · `4850c56ec` · `build.mjs` EXIT 0 |
| 4. UI ↔ backend | **implementado e validado tecnicamente** | PR #3990 · `a7e917317` · `vite build` EXIT 0 |
| 2. Bloqueio de insumo mínimo | pendente | depende de decisão de produto (bloquear ou avisar) |
| 5. Voz da marca | pendente | depende do cliente fornecer tom/regras/exemplos |

## Arquivos alterados

- `lib/vendor-brain/src/media-plan-execution.ts` — `provas`, `objecoes`, `diferencial` na campanha.
- `artifacts/api-server/src/services/marketingCopyGenerator.ts` — usa prova/objeção; `modeloDeCopy()` no lugar de `gpt-4o-mini`.
- `artifacts/api-server/src/services/piece-copy.ts` — delega para o gerador único.
- `artifacts/api-server/src/services/media-plan-auto-production.ts` — arte dirigida por produto+oferta.
- `artifacts/frontend/src/pages/PlanoMidia.tsx` — campos de provas/objeções/diferencial.
- `artifacts/frontend/src/pages/IntegrationSettingsHub.tsx` — estados reais (GA4, GTM, Lead Ads, Business Profile, Drive).

## Impacto e dependências

- Sem migration; campos novos em JSON (`mediaPlans.conteudo`).
- `alignMediaFunctionsInContent` preserva os campos novos ao salvar o plano.
- Não toca contrato HTTP existente; nenhuma rota nova.

## Testes / checks

- `node build.mjs` (gate real da API): EXIT 0 nos três PRs.
- `vite build` (frontend): EXIT 0 nos dois PRs de frontend.
- **Não executado**: teste de integração ponta a ponta (previsto para o bloco de 60 dias).

## Homologação / produção

- Merge em `main` feito; deploy automático da Contabo aplica backend e frontend.
- **Não homologado em tela** até o operador gerar uma peça com provas preenchidas.

## Bloqueios reais

- Item 2 (bloqueio de insumo): decisão entre bloquear ou avisar.
- Item 5 (voz da marca): falta material do cliente.
- Restante do diagnóstico: 9 decisões listadas no documento de diagnóstico.
