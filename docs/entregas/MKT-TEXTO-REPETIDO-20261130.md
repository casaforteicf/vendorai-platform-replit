# MKT-TEXTO-REPETIDO — geração de marketing devolvia texto repetido

Atualização: 2026-11-30. Branch: `fix/mkt-texto-repetido` (base `origin/main` `1aaa7e543`).
Merge: **squash na main em `c78856b08`** (PR [#3864](https://github.com/casaforteicf/vendorai-platform-replit/pull/3864), autorizado pelo solicitante em 2026-11-30).
Estado: **mergeado na main**; deploy automático da Contabo (cron) a partir de `c78856b08`.
Validação técnica local (build + 33 testes) registrada abaixo; **homologação funcional na tela de Anúncios ainda pendente de confirmação humana**.

## 1. Sintoma

Print da tela **Marketing → Anúncios** (tenant KRAFT), card da campanha
"Anúncio de pesquisa 1: esquadrias de pvc para intenção de alta conversão":

> Segmentação preparada para revisão
> … · KPI: Aumentar vendas para condomínio monticiano · Aumentar vendas para
> condomínio monticiano · Aumentar vendas para condomínio monticiano · …
> (repetido ~100×)

O mesmo texto aparecia cortado no fim da dobra; o resto do card (campanha,
público, oferta, contexto, diferenciais) estava correto.

## 2. Causa raiz

O plano de mídia é gerado por IA (`media-plan-period.ts`). Em repetição
degenerada, o modelo devolveu um campo inteiro com o mesmo trecho colado
dezenas de vezes (`campaign.kpiPrincipal` / `metaPrincipal`). Nada no servidor
verificava repetição ou tamanho:

- `normalizeText` só fazia `trim()`;
- `campaignField`-like não existia;
- `buildAdsAudiencePlan` interpolava `primaryKpi` direto no `summary`;
- o `summary` era persistido em `segmentacao.audiencePlan.summary` e o card do
  anúncio renderiza esse texto sem limite.

Fluxo do defeito: IA do plano → `kpiPrincipal` gigante → `marketingContext.primaryKpi`
(joins `channel.kpiPrincipal · campaign.kpiPrincipal · campaign.metaPrincipal`)
→ `audiencePlan.summary` → card na tela de Anúncios.

## 3. Correções

| # | Correção | Arquivo |
|---|---|---|
| F1 | Sanitizador de texto: colapsa segmentos consecutivos idênticos (`·`, `|`, `;`, `•`, quebra de linha), inclusive repetição "rotulada" (`KPI: X · X · X`) e repetição periódica de frase; corta excesso sem quebrar palavra. Não inventa conteúdo e não toca em texto legítimo. | `artifacts/api-server/src/lib/text-sanity.ts` |
| F2 | Plano de mídia: todos os campos textuais vindos da IA passam por `sanitizeCampaignText` com limite próprio (nome 120, objetivo 220, público 200, oferta 200, mensagem 500, regra geográfica 600, KPI 160, meta 240, função/frequência do canal 240/180). Repetição deixa de ser persistida. | `artifacts/api-server/src/services/media-plan-period.ts` |
| F3 | Resumo do plano de anúncio: cada campo é cortado no seu limite e o resumo inteiro em 1400 caracteres; `repairStoredAudiencePlan` repara planos **já salvos** na leitura (`GET /ads/campaigns`) sem reescrever o banco. | `artifacts/api-server/src/services/ad-audience-plan.ts`, `artifacts/api-server/src/routes/ads.ts` |
| F4 | Copy gerada (headline/apoio/CTA) também passa pelo sanitizador antes do corte de tamanho. | `artifacts/api-server/src/services/marketingCopyGenerator.ts` |
| F5 | Pilar da mídia: o rótulo antes dos dois-pontos ("Conversão: …") volta a mandar. Antes, palavras do texto descritivo venciam — "Landing Page" virava pilar `prova` porque a descrição cita "prova" (teste existente falhava). | `artifacts/api-server/src/services/media-channel-functions.ts` |

## 4. Validação executada

| Verificação | Comando | Resultado |
|---|---|---|
| Sanitizador (repetição, separadores, corte) | `vitest run src/lib/text-sanity.test.ts` | **6/6 OK** |
| Resumo do anúncio (repetição + reparo do salvo) | `vitest run src/services/ad-audience-plan.test.ts` | **3/3 OK** |
| Copy gerada (repetição + limites originais) | `vitest run src/services/marketingCopyGenerator.test.ts` | **4/4 OK** (inclui os 2 testes que já existiam) |
| Funções de canal / pilar | `vitest run src/services/media-channel-functions.test.ts` | **14/14 OK** (antes 13/14 — Landing Page) |
| Política de produção de mídia | `vitest run src/services/media-plan-auto-production-policy.test.ts` | **OK** |
| Suíte do lote | 5 arquivos | **33/33 passando** |
| Gate de bundle da API | `node ./build.mjs` | **EXIT 0** (19 s) |
| Gate `tsc` (CLAUDE.md) | `tsc -p tsconfig.launch-ci.json --noEmit` | **NÃO passou**: 657 erros **pré-existentes** de dependência (`drizzle-orm` duplicado, `TS6305`); **0 erros** nos arquivos deste lote. |

## 5. O que NÃO foi validado

- Sem acesso à Contabo/login de tenant: não regerei o plano real nem abri a tela
  de Anúncios. A prova é unitária (mesmo formato do print) + build.
- O dado antigo em `campaigns.conteudo` / `ad_campaigns.segmentacao` continua
  sujo no banco; a tela de Anúncios mostra reparado (leitura), mas a tela de
  **Campanhas** exibe o `kpiPrincipal` do plano salvo (lá o badge é truncado em
  uma linha, então não quebra o layout). Regerar o plano corrige a origem.
- Nenhum merge/deploy executado por este lote.

## 6. Próximos passos

1. Validar em homologação: abrir Marketing → Anúncios e conferir que o card não
   tem mais repetição.
2. Regerar o plano de mídia do tenant afetado (a IA nova já sai sanitizada) e
   conferir `kpiPrincipal`/`metaPrincipal` no retorno.
3. Se quiser limpar o histórico: script de migração aplicando
   `repairStoredAudiencePlan` em `ad_campaigns.segmentacao` e
   `sanitizeCampaignText` nos campos de `campaigns.conteudo`.

## 7. Arquivos alterados

- `artifacts/api-server/src/lib/text-sanity.ts` (novo)
- `artifacts/api-server/src/lib/text-sanity.test.ts` (novo)
- `artifacts/api-server/src/services/ad-audience-plan.ts`
- `artifacts/api-server/src/services/ad-audience-plan.test.ts` (novo)
- `artifacts/api-server/src/services/marketingCopyGenerator.ts`
- `artifacts/api-server/src/services/marketingCopyGenerator.test.ts`
- `artifacts/api-server/src/services/media-channel-functions.ts`
- `artifacts/api-server/src/services/media-plan-period.ts`
- `artifacts/api-server/src/routes/ads.ts`
