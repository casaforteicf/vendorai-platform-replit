# CRM-ACESSO-ETAPAS — acesso a leads por função e etapa operacional

- **Lote:** CRM-ACESSO-ETAPAS-20261204
- **Versão da spec:** 1.0
- **Módulo:** CRM (leads/negócios) + pipelines operacionais (Assistência/Execução)
- **Origem:** pedido do dono em 2026-12-03 — a função **Projetista** precisa enxergar todos os leads da pipeline **Assistência** e da pipeline **Execução** nas etapas **“Em Projeto”** e **“Iniciar Produção”**, com essa liberação configurada pelo **admin do tenant dentro do CRM**.

## 1. Problema e contexto

Hoje a visibilidade do CRM é binária: administrador vê a carteira inteira do tenant; **qualquer outra função vê apenas registros com `assigned_to = eu`** (`buildUserFunctionFilter` / `seesWholeTenantWallet`, `artifacts/api-server/src/middlewares/auth.ts:530` e `lib/crm-visibility.ts`).

Consequência prática na **Krafht esquadrias de PVC** (`tenant 251bd295-39f9-49bf-a12b-4b3e3d763798`), levantada no banco de produção:

| Dado | Valor |
| --- | --- |
| Função custom | **Projetista** (`tenant_user_functions.id = 76acf35a-ffd7-4fd8-810a-c3777d4508e6`) |
| Usuário | Daniel Projetos — `user_function = outro`, `custom_function_id = Projetista` |
| Execução `projeto` | label **“Em Projeto”**, `responsaveis_funcoes = {custom:76acf35a…}` |
| Execução `producao_a_iniciar` | label **“Iniciar Produção”**, `responsaveis_funcoes = {custom:19a7b739…}` (Produção) |
| Assistência (`pipeline = suporte`) | 7 etapas; Projetista aparece só em `agendamento_assistencia` |

O card operacional aparece para ele, mas o lead por trás não: `/api/leads` filtra por `assigned_to`, e `GET /api/leads/:id` responde 403 quando `assigned_to ≠ sub` (`leads.ts:1400`). Ou seja, ele não consegue trabalhar a fila dessas etapas.

O campo `tenant_user_functions.lead_access_scope` existe (`assigned` / `territory` / `all_authorized`), é editável só para funções “empresa externa” e **não é lido por nenhuma regra de visibilidade** — não serve como base sem definir “autorizado”.

## 2. Objetivo

Permitir que o **admin do tenant** libere, por função, um conjunto de **(pipeline, etapa)** onde a função enxerga **todos** os leads/cards daquela etapa — independentemente de quem é o responsável — e trabalhe neles (abrir ficha, histórico, anexos, comentar, criar atividade, avançar etapa do card), **sem** poder assumir/transferir o responsável.

## 3. Não-objetivos

- Não muda quem pode **transferir** card/negócio (`canChangeDealOwner` permanece).
- Não altera permissões de **módulos/menu** (`moduleAccess`, `tenantNavModules`).
- Não muda a carteira de vendedor/representante (continua `assigned`).
- Não cria “visão total do tenant” para função que não seja admin.
- Não reescreve `pipeline_stages.responsaveisFuncoes` (que segue definindo **quem pode ser responsável** pela etapa).

## 4. Modelo de dados

Nova tabela `crm_function_stage_access` — uma linha por etapa liberada:

```sql
CREATE TABLE IF NOT EXISTS crm_function_stage_access (
  id          text PRIMARY KEY,
  tenant_id   text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  function_id text NOT NULL REFERENCES tenant_user_functions(id) ON DELETE CASCADE,
  pipeline    text NOT NULL,
  stage_key   text NOT NULL,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS crm_function_stage_access_uq
  ON crm_function_stage_access (tenant_id, function_id, pipeline, stage_key);
CREATE INDEX IF NOT EXISTS crm_function_stage_access_stage_idx
  ON crm_function_stage_access (tenant_id, pipeline, stage_key);

ALTER TABLE crm_function_stage_access ENABLE ROW LEVEL SECURITY;
CREATE POLICY vendorai_tenant_access ON crm_function_stage_access
  USING (app_security.is_super_admin() OR tenant_id = app_security.current_tenant_id())
  WITH CHECK (app_security.is_super_admin() OR tenant_id = app_security.current_tenant_id());
CREATE POLICY vendorai_tenant_guard ON crm_function_stage_access
  USING (app_security.is_super_admin() OR tenant_id = app_security.current_tenant_id())
  WITH CHECK (app_security.is_super_admin() OR tenant_id = app_security.current_tenant_id());
```

- Migration: `lib/db/migrations/202612041200_crm_function_stage_access.sql` (aplicada no boot da API pelo motor de `apply-migrations.ts`; não usar `drizzle-kit push` em banco populado).
- Espelho Drizzle: `lib/db/src/schema/crm_function_stage_access.ts` + export em `lib/db/src/schema/index.ts`.
- **Sem linha = sem liberação**: função sem registros mantém exatamente o comportamento atual. Remover todas as linhas volta ao padrão.

## 5. Regra de resolução

Novo módulo `artifacts/api-server/src/lib/crm-stage-access.ts`:

```ts
type StageGrant = { pipeline: string; stageKey: string };

// Função efetiva do usuário: customFunctionId OU a linha com systemKey = userFunction.
resolveFunctionIdFor(user): Promise<string | null>;

// [] quando não há liberação (comportamento intacto).
stageGrantsFor(user): Promise<StageGrant[]>;

// Cache por request (WeakMap<Request, Promise<Set<string>>>), 1 consulta:
//   select distinct lead_id from work_cards
//    where tenant_id = $1 and lead_id is not null
//      and (pipeline, etapa) in grants
authorizedLeadIdsFor(req): Promise<Set<string>>;

canAccessCrmRecord(req, { leadId, assignedTo }): Promise<boolean>;
//  admin → true
//  assignedTo === user.sub → true
//  leadId ∈ authorizedLeadIds → true
//  senão → false
```

Regra de ouro: **lista e detalhe usam a mesma função** (`CanAccessCrmRecord`), como o contrato de `crm-visibility.contract.test.ts` já faz para admin.

## 6. Pontos de aplicação

1. `middlewares/auth.ts#buildUserFunctionFilter` passa a ser **assíncrona** e devolve
   `or(eq(table.assignedTo, sub), inArray(leadColumn, ids))` quando o usuário tem liberação;
   sem liberação, devolve o `eq(assignedTo, sub)` de hoje. `leadColumn` = `table.id` para
   `leads` e `table.leadId` para `deals`/`entregas`/`agendamentos`/participantes.
   O compilador aponta todos os call sites (leads, deals, entregas, agendamentos,
   `crm_deal_participants`, `crm_company_master`, `activities`) — nenhum fica silencioso.
2. Leituras/mutações por ID que hoje comparam `assignedTo !== sub` passam a usar
   `canAccessCrmRecord` (leads `GET/PATCH/DELETE/:id`, deals `PATCH/:id`, histórico).
3. `entregas.ts#restrictedToOwnWork` continua igual (não aperta funções que hoje veem
   todos os cards), mas o **card** de etapa liberada sempre responde em
   `GET /work-cards/:id` e nas ações de etapa, mesmo para função restrita.
4. Sem mudança em `deals`/`leads` de outros tenants: `tenant_id` continua obrigatório.

## 7. API

- `GET /api/tenants/:tenantId/user-functions/:functionId/stage-access` → `{ grants: StageGrant[] }`
- `PUT /api/tenants/:tenantId/user-functions/:functionId/stage-access`
  body `{ grants: StageGrant[] }` (substitui o conjunto), resposta `{ grants }`.
  - valida que `pipeline`/`stage_key` existem em `pipeline_stages` do tenant;
  - normaliza duplicatas; máximo 200 linhas;
  - exige admin do tenant (ou super admin) — mesma guarda das rotas de `user-functions`;
  - registra no histórico de configuração do tenant (mesmo padrão dos outros PATCH de configuração).
- Funções **builtin** editadas na tela de Funções já criam/atualizam a linha de override
  em `tenant_user_functions` (`systemKey`), então herdam o mesmo endpoint.

## 8. UI (CRM do tenant)

`artifacts/frontend/src/pages/Usuarios.tsx`, diálogo de Função (criar/editar custom e padrão):

- Nova seção **“Acesso aos leads por etapa”**, abaixo de “Acesso padrão”:
  - texto: “Por padrão a função vê só os leads atribuídos a ela. Marque etapas para ela ver e trabalhar todos os leads que estão nelas.”
  - lista agrupada por pipeline (ordem de `ordem`), com `Checkbox` por etapa e “Selecionar todas” por pipeline;
  - contador “N etapas liberadas”; vazio = comportamento atual.
- Salva junto com a função (PUT após salvar a função), com `toast` de confirmação e
  `queryClient.invalidateQueries` do cache de leads/work-cards.
- Somente leitura quando o usuário logado não é admin do tenant (mesma regra da tela hoje).

## 9. Segurança e consistência

- Nenhuma liberação é inferida automaticamente (nem de `responsaveisFuncoes`): admin precisa marcar.
- A resolução considera `users.active` e o `tenant_id` do JWT; função de outro tenant não vaza.
- Detalhe e lista usam o mesmo predicado; 404/403 continuam sem revelar existência de lead de outro tenant.
- Auditoria: alteração de grants entra no histórico de configuração que a tela já usa.

## 10. Testes

- `lib/crm-stage-access.test.ts`: sem grants → filtro idêntico ao de hoje; com grants → `or(assigned_to, inArray)`; admin → sem filtro; tenant diferente → não resolve.
- `lib/crm-stage-access.contract.test.ts`: `buildUserFunctionFilter` e `canAccessCrmRecord` usam a mesma resolução (guard contra a divergência lista × detalhe do #3729).
- `users.stage-access.test.ts`: PUT valida etapa inexistente (422), substitui o conjunto, é idempotente e exige admin (403).
- Manual (Krafht): (a) Daniel vê cards em “Em Projeto” e “Iniciar Produção”; (b) **não** vê “Produção — Em Andamento”; (c) vê todos os cards da Assistência; (d) abre o lead e comenta/avança; (e) não consegue transferir responsável; (f) outro vendedor e admin sem mudança.

## 11. Rollout

1. Migration nova entra no boot do deploy (homologação → produção, healthcheck já existente).
2. Deploy do backend + frontend.
3. Configurar na Krafht: Função **Projetista** → Assistência (7 etapas) + Execução (`projeto`, `producao_a_iniciar`).
4. Validar com o login do Daniel e com um vendedor (não regressão).
5. Registrar em `docs/entregas/CRM-ACESSO-ETAPAS-20261204.md`.

**Rollback:** `git revert` do lote; a tabela pode ficar (inócua sem linhas). Em emergência, `TRUNCATE crm_function_stage_access` volta ao comportamento atual sem deploy.

## 12. Riscos

- **Performance**: 1 consulta extra por request só para quem tem grants; já existe índice `ix_work_cards_tenant_pipeline_etapa`, e o resultado é cacheado por request.
- **Escopo percebido**: o projetista passa a ver o **lead comercial inteiro** (dados, negócios, propostas vinculadas) das etapas liberadas — comportamento desejado e documentado.
- **Configuração esquecida**: sem marcar nada, nada muda; a tela mostra claramente “nenhuma etapa liberada”.
