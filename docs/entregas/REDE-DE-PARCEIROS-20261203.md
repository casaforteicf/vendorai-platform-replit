# REDE-DE-PARCEIROS — negócios compartilhados entre empresas (2026-12-03)

- **Lote:** REDE-DE-PARCEIROS
- **Solicitante:** Marcos Reisdorfer — "a Windoor é empresa parceira da Krafht… dentro do tenant Krafht temos vários usuários em funções diferentes… o negócio vai compartilhar em várias etapas (financeiro, execução…)".
- **Status:** em implementação — **Fase 1 concluída** (implementada e validada tecnicamente).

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

## Próximas fases

2. Seletor de etapa do destino + mapeamento salvo por parceria (fim do campo texto livre).
3. Permissões/visibilidade por etapa + encerramento automático da participação.
4. Painel da rede (parceiros, etapas, usuários autorizados por função, comissões, tipo de vínculo).
5. Roteamento por função com fila (round-robin) e SLA por etapa.

## Preparação do caso real (pendente da publicação)

- Criar parceria **Windoor (owner) → Krafht (partner)** com usuário autorizado **Edi Krasnievicz** (Orçamentista).
- Encaminhar 1 dos 16 leads da Windoor para a etapa `proposta` e validar na tela nova.

## Data de atualização

2026-12-03
