# REDE-DE-PARCEIROS — negócios compartilhados entre empresas (2026-12-03)

- **Lote:** REDE-DE-PARCEIROS
- **Solicitante:** Marcos Reisdorfer — "a Windoor é empresa parceira da Krafht… dentro do tenant Krafht temos vários usuários em funções diferentes… o negócio vai compartilhar em várias etapas (financeiro, execução…)".
- **Status:** em implementação — **Fases 1, 2 e 3 concluídas** (implementadas e validadas tecnicamente).

## Diagnóstico que originou o lote

O modelo de dados já suporta o caso: `deal_tenant_participations` guarda **uma posição por empresa** no mesmo negócio
(pipeline, etapa, responsável, comissão), e a função responsável de cada etapa vem de
`pipeline_stages.responsaveis_funcoes` (na Krafht: Orçamento → Orçamentista, Negociação → vendedor, etc.).
O que faltava era **superfície de uso**:

1. a API `GET /tenants/:id/representation-work` existia, mas **nenhuma tela a consumia** — a empresa que recebe
   o negócio não tinha onde trabalhar;
2. a etapa de destino era **texto livre** no diálogo de encaminhamento;
3. permissão/visão era por parceria, não por etapa;
4. cada direção exige uma parceria própria (sem visão de rede);
5. sem fila por função (round-robin) nem SLA visível.

## Fase 1 — tela "Negócios de parceiros" (concluída)

- Nova página `artifacts/frontend/src/pages/ParceirosNegocios.tsx`, rota `/parceiros/negocios` e item no menu CRM.
- Consome `representation-work` e agrupa os cards pelas **etapas da pipeline da própria empresa**.
- Cada card mostra: negócio, contato, empresa de origem, responsável/função, valor, **SLA da etapa**
  ("Atrasado há N d", "Vence hoje", "Vence em N d") e comissão quando houver.
- Ações: **Mover etapa** (só a posição da própria empresa), **Assumir** (quando a parceria permite
  `assign_partner_user`) e **Devolver para a origem** (`handoff-company` com observação).
- Backend: `GET /representation-work` passou a devolver `stageLabel`, `stageSlaMinutes` e `originTenantName`
  (join com `pipeline_stages` do tenant executor e `tenants` de origem).
- Regras puras extraídas para `src/lib/representationWork.ts` com testes (`representationWork.test.ts`, 3 casos:
  SLA, agrupamento por etapa, contagem de atrasados).

**Validação:** `vite build` **EXIT 0** · `vitest representationWork` **3/3** · `node build.mjs` **EXIT 0**.

## Fase 2 — seletor de etapa do destino (concluída)

- **Novo endpoint** `GET /api/commercial-partnerships/:partnershipId/stages?pipeline=comercial&sourceStage=…`:
  devolve as **etapas reais da empresa de destino** (key/label/ordem/SLA) e a **etapa sugerida** pelo
  mapeamento automático (`resolveStageForTenant`). Autorizado para o dono do vínculo (quem envia) e para
  o parceiro; super admin também.
- **LeadWorkspace**: o campo de texto livre ("digite `proposta`") virou **seletor** com as etapas do destino;
  a sugestão aparece como placeholder ("Sugerida: Orçamento") e a **última escolha fica salva por parceria**
  (memória local), então o próximo encaminhamento já vem preenchido.
- Regras puras em `src/lib/partnerForwardStages.ts` + **4 testes** (memória, sugestão, etapa inexistente, storage).

**Validação:** `vite build` **EXIT 0** · `vitest` (partnerForwardStages + representationWork) **7/7** ·
`node build.mjs` **EXIT 0** · testes de contrato da API **24/24** · guardas de contrato/catálogo **ok**.

> Observação de infraestrutura: o `pretest` do frontend (`audit-ui-integrity`) **já falha na `main`**
> (baseline desatualizado: httpContract 201/170, visibleError 65/56, generatedMutateAsync 24/23,
> formButton 8/0). Não é regressão deste lote — os arquivos novos não adicionam nenhum desses achados.

## Fase 3 — permissões por etapa, encerramento automático e histórico (concluída)

- **Coluna `stage_permissions` (jsonb)** em `tenant_commercial_partnerships` — aplicada por `ALTER TABLE`
  em **produção** (`vendorai_migration_prepare`) e **homologação** (`vendorai_homolog`), com default `{}`.
  O projeto não tem runner de migração; a alteração está registrada aqui e no schema Drizzle.
- **API**: `POST/PATCH /tenants/:id/commercial-partnerships` aceita `stagePermissions`
  (`{"proposta": ["view_lead","create_proposal"], ...}`).
- **Regra única** `resolveStagePermissions` (`lib/partnership-permissions.ts`): usa a sobrescrita da etapa,
  cai para o padrão da parceria, remove duplicatas e **nunca** delega `close_deal` ao parceiro.
  Aplicada no `forward` (criação), no `handoff` (mudança de empresa) e na **movimentação de etapa** da
  participação — ou seja, a visibilidade/ação do parceiro acompanha a etapa.
- **Encerramento automático**: quando o negócio chega a etapa terminal (`ganho`, `perdido`, `entregue`,
  `concluido`, `cancelado`), as participações ativas viram `status=ended` com `ended_at` (histórico
  preservado). O erro não derruba o PATCH (log de aviso).
- **Histórico na tela**: `GET /representation-work?status=all` devolve encerrados e a página ganhou o
  botão **"Mostrar encerrados"** (cards somente leitura).

**Validação:** `node build.mjs` **EXIT 0** · `vitest` (`partnership-permissions` 4 + matriz/contrato) **24/24** ·
`vite build` **EXIT 0** · guardas de contrato/catálogo **ok**.

> Pendências registradas: UI para editar `stagePermissions` entra no painel da rede (Fase 4).

## Próximas fases

2. ~~Seletor de etapa do destino + mapeamento~~ — **feito**;
3. ~~Permissões/visibilidade por etapa + encerramento automático~~ — **feito** (UI de configuração na Fase 4);
4. Painel da rede (parceiros, etapas, usuários autorizados por função, comissões, tipo de vínculo).
5. Roteamento por função com fila (round-robin) e SLA por etapa.

## Preparação do caso real (pendente da publicação)

- Criar parceria **Windoor (owner) → Krafht (partner)** com usuário autorizado **Edi Krasnievicz** (Orçamentista).
- Encaminhar 1 dos 16 leads da Windoor para a etapa `proposta` e validar na tela nova.

## Data de atualização

2026-12-03
