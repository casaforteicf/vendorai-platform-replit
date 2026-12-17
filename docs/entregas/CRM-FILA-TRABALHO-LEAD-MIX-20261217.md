# CRM-FILA-TRABALHO-LEAD-MIX-01 — Fila de Trabalho misturava ações e negócios de outro processo

- **Data:** 2026-12-17
- **Versão:** v1
- **Solicitante:** Marcos Reisdorfer (print da Central de Trabalho)
- **Status:** implementado, validado tecnicamente, aprovado pelo dono e **publicado** em 2026-12-17; **homologação visual da tela não foi executada antes da publicação**.
- **Branch:** `fix/crm-workcenter-lead-mix-20261217` (base `origin/main` `57ef4d648`; mergeada)
- **Commits:** `764b2186a` (correção + testes), `4a5c94982` e `6b264e769` (registro), merge `1d7c87061`
- **PR:** [#4222](https://github.com/casaforteicf/vendorai-platform-replit/pull/4222) (mergeado por squash em 2026-12-17)
- **Aprovação:** solicitação explícita do dono em 2026-12-17 ("Sim, publicar agora")
- **Publicação:** backend `vendorai-api:main-1d7c87061` (`commit=1d7c87061…`); frontend release `104187b816b2f0959cebd9b8c4adeeb78eef8459` (main de 2026-12-17, contém o merge `1d7c87061` e o commit seguinte `#4223`).

## Sintoma

A **Central de Trabalho → Fila de trabalho** exibia o mesmo contato em vários cards com
informações divergentes (etapa/responsável/ação) e misturava a ação de um negócio antigo
em cards de outro negócio do mesmo lead.

Exemplos do print:

- três cards "Ricardo" (etapas Qualificado / Negociação / Em aquecimento, responsáveis diferentes);
- "Renato Rui Relogi", "Cristian" e "Denilson" apareciam duas vezes, com o mesmo
  "Realizar primeiro contato" vencido copiado para o card antigo de aquecimento;
- um negócio criado no mesmo dia (10:21 locais) já aparecia como vencido em 08/10/2026.

## Causa raiz

1. **Vazamento de atividade entre negócios do mesmo lead.** O agrupamento
   `pendingByLead` considerava qualquer atividade pendente com `leadId`, mesmo quando
   ela tinha `dealId` de **outro** negócio. O card de um negócio sem ação própria caía
   nesse fallback e exibia título/prazo/responsável do negócio vizinho. O
   `LeadWorkspace` já usa a regra correta (`!a.dealId || a.dealId === deal.id`), então a
   fila estava fora do contrato da ficha do lead.
2. **Retomadas históricas continuavam na fila ativa.** `POST /deals/:id/resume-commercial`
   mantém o processo antigo em `em_aquecimento` com
   `relationshipStage = "aquecimento_retomado"` para auditoria. O LeadWorkspace e o
   Pipeline de Relacionamento já ignoram esse sentinela; a Central de Trabalho não, e por
   isso listava o card antigo ao lado do novo.

Nenhum desses defeitos é de isolamento entre tenants: os dois lados são do mesmo tenant.

## Evidência na produção (somente leitura, 2026-12-17)

Ambiente: Contabo, banco `vendorai_migration_prepare` do container `vendorai-prod-db`.
Tenant observado: **Krafht esquadrias de PVC** (`251bd295-39f9-49bf-a12b-4b3e3d763798`).

| Métrica apurada | Resultado |
| --- | --- |
| Cards ativos montados pela tela (80 negócios + 1 lead sem negócio) | **81** (bate com o print) |
| Cards que eram retomadas históricas (`aquecimento_retomado`) | **6** |
| Cards ativos com ação exibida de **outro** negócio do mesmo lead | **9** (6 históricos + 3 legítimos) |

Caso reproduzível: lead `Ricardo` (`d384ffae-2eb8-49c4-82f6-7fd1f76fbfa1`), negócio novo
`f8c68a2b-34fc-4e8b-9b4b-1d0de321c286` criado em 2026-12-17 13:21 UTC, sem nenhuma
atividade pendente própria. A fila mostrava nele a atividade
"Vendi preparou acompanhamento para aprovação" de 08/10/2026 pertencente ao negócio
`b8093390-3431-42df-b0c3-82b36eca4fee`.

## O que mudou

| Arquivo | Mudança |
| --- | --- |
| `artifacts/frontend/src/lib/workCenterQueue.ts` | Extrai a montagem da fila para função pura. `byLead` agora recebe **só** atividades sem `dealId`; atividades com `dealId` ficam exclusivamente no negócio dono. Ignora negócios com `relationshipStage = "aquecimento_retomado"` sem transformar o lead em "sem negócio". Mantém separados negócios ativos distintos do mesmo lead. |
| `artifacts/frontend/src/pages/WorkCenterHome.tsx` | Passa a usar o helper; remove o agrupamento interno que causava o vazamento. |
| `artifacts/frontend/src/lib/workCenterQueue.test.ts` | 6 testes de regressão: vazamento entre negócios, fallback de atividade sem negócio, última alternativa `proximaAcao`, retomada histórica, lead sem item "sem negócio" e preservação de negócios ativos distintos. |

Sem alteração de contrato de API, banco, migration ou deploy.

## Validação

| Gate | Comando | Resultado |
| --- | --- | --- |
| Testes direcionados | `pnpm exec vitest run --config vitest.config.ts src/lib/workCenterQueue.test.ts` | **6/6 passando** |
| Build do frontend | `pnpm run build` | **EXIT 0** (1m 02s); pós-build `audit:bundle` **OK** |
| Encoding | `node scripts/check-source-encoding.mjs artifacts/frontend/src` | **OK** |
| Tipos do frontend (com libs compiladas) | `pnpm exec tsc -p tsconfig.json --noEmit` | **371 erros**, todos pré-existentes: comparação antes/depois no mesmo worktree deu **0 novos e 0 removidos**; zero erros nos arquivos tocados |
| `typecheck:libs` | `pnpm run typecheck:libs` | **EXIT 2** por erro pré-existente em arquivo não tocado: `lib/vendor-brain/src/arqdor-concept-adapter.test.ts(38,12): TS2790` |
| Contabo — checkout isolado (`/tmp/val-crm-fila-20261217`, commit `4a5c94982`) | `vitest` direcionado + `pnpm run build` | **6/6 testes** e **build EXIT 0** (57,56s); `audit:bundle` **OK**. Checkout temporário removido depois. |
| Publicação em produção (Contabo) | `last-frontend-status` / `last-status` + bundle publicado | **Publicado**: frontend `104187b8…` ativo; `WorkCenterHome-local-G8CPMRve.js` contém o filtro `aquecimento_retomado` (release anterior não continha); `GET /api/auth/healthz` **200**; `https://app.appvendorai.com/` **200**. |
| Homologação funcional visual | — | **não executada antes da publicação**; autorizada a publicação direta pelo dono. Validação visual na tela pelo usuário (Ctrl+Shift+R) permanece pendente de confirmação. |

Baseline de tipos: `origin/main` `57ef4d648` no mesmo worktree, com a alteração revertida
temporariamente; logs em `.work-tsc-frontend-baseline.log` e `.work-tsc-frontend-2.log`
(não versionados). A validação técnica também foi reexecutada na Contabo, em clone raso
isolado do branch (`4a5c94982`), sem tocar nos containers de produção/homologação.

## Impacto e riscos

- Somente frontend; a fila passa a mostrar menos cards (históricos saem) e pode mostrar
  "Próxima ação não definida" em negócios que antes herdavam uma ação indevida. É o
  comportamento correto: a ação passa a ser do negócio que a possui.
- Negócios ativos diferentes do mesmo lead continuam aparecendo separados; a correção não
  apaga nem arquiva dados.
- Sem migração; rollback é o release anterior do frontend (`/var/www/vendorai-app/releases/`).

## Pendências

1. ~~Abrir PR em rascunho com esta evidência.~~ Feito: [#4222](https://github.com/casaforteicf/vendorai-platform-replit/pull/4222), mergeado em `1d7c87061`.
2. ~~Integração: reconciliar com a `main`, repetir gates e validar.~~ Feito: a branch estava na
   base da `main` vigente (`57ef4d648`), sem conflitos; gates repetidos em sandbox e Contabo.
3. ~~Aprovação do dono e promoção.~~ Feito: aprovação explícita do dono e publicação verificada
   nos status de deploy e no bundle do frontend.
4. Confirmar visualmente a Fila de Trabalho em produção com Ctrl+Shift+R; se o problema ainda
   ocorrer, abrir novo lote com novo print e logs.

## Próximo passo

Validação visual da tela pelo usuário em produção. Nenhum bloqueio técnico conhecido no escopo
deste lote.
