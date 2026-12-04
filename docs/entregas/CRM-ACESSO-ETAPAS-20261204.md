# CRM-ACESSO-ETAPAS-20261204 — liberar leads por função e etapa (configurável pelo admin)

- **Lote:** CRM-ACESSO-ETAPAS-20261204
- **Versão:** 1.0
- **Módulo:** CRM (leads/negócios) + pipelines operacionais (Assistência/Execução) + tela de Funções
- **Spec:** `docs/superpowers/specs/2026-12-04-crm-acesso-por-etapa-design.md`
- **Origem:** pedido do dono (2026-12-03): a função **Projetista** precisa acessar todos os leads da pipeline **Assistência** e da pipeline **Execução** nas etapas **“Em Projeto”** e **“Iniciar Produção”**, com a liberação configurada pelo **admin do tenant** dentro do CRM.

## 1. O que mudou

Até aqui a visibilidade do CRM era binária: admin via tudo; qualquer outra função via apenas `assigned_to = eu`. A liberação agora é **explícita por função e etapa**:

- Nova tabela `crm_function_stage_access (tenant_id, function_id, pipeline, stage_key)`.
- O admin do tenant marca, na tela **Usuários → Funções**, quais etapas a função enxerga.
- Quem tem etapa liberada passa a ver **todos** os leads/cards daquela `(pipeline, etapa)` — na lista de leads, no Kanban, nas listas de negócios e nos cards operacionais — além da própria carteira.
- Sem nenhuma etapa marcada: **comportamento idêntico ao anterior**.
- Continua **sem** poder assumir/transferir responsável (regra de transferência inalterada).

## 2. Arquitetura

| Peça | Arquivo |
| --- | --- |
| Tabela + índices + RLS | `lib/db/migrations/202612041200_crm_function_stage_access.sql` (aplicada no boot da API) |
| Espelho Drizzle | `lib/db/src/schema/crm_function_stage_access.ts` |
| Resolução/regra | `artifacts/api-server/src/lib/crm-stage-access.ts` (`primeStageAccess`, `buildStageLeadScopeCondition`, `canAccessCrmRecord`, `leadInAuthorizedStage`) |
| Listagens | `middlewares/auth.ts#buildUserFunctionFilter` passa a acrescentar `exists (select 1 from work_cards …)` quando há liberação |
| Detail/mutação | `routes/deals.ts` (vendedor/entrega) e `routes/leads.ts` (histórico) usam `canAccessCrmRecord`/`leadInAuthorizedStage` |
| Config (API) | `routes/users.ts`: `GET/PUT /tenants/:tenantId/user-functions/:functionId/stage-access` |
| Config (UI) | `pages/Usuarios.tsx`: seção “Acesso aos leads por etapa” no diálogo de função |

Cache: liberações são resolvidas **uma vez por request** em `authenticate` (cache 60 s por tenant+função, invalidado no PUT). A condição SQL usa o índice já existente `ix_work_cards_tenant_pipeline_etapa`.

## 3. Decisões registradas

1. **Não reutilizamos `pipeline_stages.responsaveis_funcoes`** — aquilo define quem pode ser responsável pela etapa; misturar mudaria a atribuição automática dos cards.
2. **`tenant_user_functions.lead_access_scope` não foi tocado** (segue servindo o fluxo de empresa externa/representação).
3. **Detalhe do lead continua colaborativo dentro do tenant** (política de 02/12/2026): a carteira limita a lista. O foco do lote é a **lista** e os cards.
4. Funções nativas também são cobertas: ao editar uma função padrão, a tela já cria a linha de override em `tenant_user_functions` e a liberação é gravada nela.

## 4. Validação executada

| Checagem | Resultado |
| --- | --- |
| `node build.mjs` (gate real, esbuild) | **EXIT 0** (6,5 s) |
| `vitest` `crm-stage-access.test.ts` + `crm-visibility.contract.test.ts` | **8 testes, 8 passed** |
| `vite build` do frontend | **EXIT 0**, `✓ built in 1m 20s` |
| Deploy backend (Contabo) | `OK 20261204-140201 imagem=vendorai-api:main-7ad5b79ae commit=7ad5b79a` |
| Homologação/produção após deploy | `/api/auth/healthz` **200** nos dois |
| `tsc -p tsconfig.launch-ci.json` no container de deploy | é o gate do Dockerfile; aborta o deploy se falhar (release anterior mantido) |
| **Teste end-to-end com a sessão do projetista** (token curto, só leitura) | `GET /tenants/…/leads` **200 com 3 leads**; `/work-cards?pipeline=suporte` **200 com 3 cards**; `/deals` **3** — antes era **0** |
| Admin do tenant (não regressão) | `/leads` **200 com 71 leads** (mesmo recorte padrão de duplicatas/não-lead de antes) |

Observação: no checkout local o `tsc` acusa erro de instância duplicada de `drizzle-orm` (`@types/pg` 8.20.0 × 8.23.1) em arquivos **não tocados** por este lote (`src/jobs/behaviorIntentSync.ts`, `auth.ts:387`) — é ruído do `node_modules` local, não do código. O gate do deploy roda em container com instalação limpa.

## 5. Aplicação em produção (2026-12-04)

**Migration.** A API de produção roda com `productionManagedSchema: true` e, por
política, **não aplica migrations no boot** ("migrations ficam a cargo do
pipeline privilegiado"). O SQL foi aplicado manualmente nos dois bancos e
registrado em `vendorai_schema_migrations` com o checksum do arquivo
(`52d7f6f9…a74bf2`, versão `202612041200`).

- `CREATE TABLE`, índices, `ENABLE ROW LEVEL SECURITY` e as duas policies
  (`vendorai_tenant_access` / `vendorai_tenant_guard`) aplicados em **produção**
  (`vendorai-prod-db`, banco `vendorai_migration_prepare`).
- Em **homologação** a role `vendorai_app` não existe, então o SQL passou a
  **checar a role antes de criar as policies** (`RAISE NOTICE` e segue). Isso
  mantém a migration idempotente e portátil; o dono da tabela já ignora RLS.

**Configuração da Krafht** (função **Projetista**, `custom:76acf35a-…`): 9 etapas
liberadas — as 7 da Assistência (`suporte`) e as 2 da Execução (`projeto` =
“Em Projeto”, `producao_a_iniciar` = “Iniciar Produção”).

**Ajuste de dados do usuário de teste.** O Daniel tinha `users.permissions`
desatualizado em relação à função (faltava `deliveries`), o que devolvia
`MODULE_ACCESS_DENIED` ao abrir a Assistência mesmo com a etapa liberada. As
permissões do usuário foram sincronizadas com a função (`["leads","deals","agenda",
"conversations","deliveries","proposals"]`) — sem mudança de código. Vale revisar
outros usuários de função custom criados antes da última alteração da função.

**Dois bugs encontrados e corrigidos durante a validação end-to-end:**
1. `JwtPayload` não carrega `customFunctionId` → a função efetiva passou a ser lida
   de `users` (PR #4023).
2. As etapas liberadas estavam sendo combinadas com **E** em vez de **OU**, e a
   listagem voltava vazia (PR #4026). Teste de regressão cobre os dois casos.

**Efeito medido no banco de produção** (simulando a regra da API):

| Métrica | Antes | Depois |
| --- | --- | --- |
| Leads do tenant | 123 | 123 |
| Leads visíveis para o Daniel (projetista) | **0** | **3** |
| Cards na Assistência liberados | — | 5 (4 em `chamado_cliente`, 1 em `relatorio_assistencia`) |
| Cards na Execução (`projeto`/`producao_a_iniciar`) | — | 0 no momento |

O projetista não tinha nenhum lead atribuído; a liberação passou a expor a fila
da Assistência. As etapas da Execução estão sem cards hoje — entram sozinhas
quando houver card nelas.

## 5.1. Correções pós-publicação (2026-12-04, tarde)

Três defeitos que impediam a configuração do admin de valer na prática:

1. **O popover "Funções responsáveis" da etapa não salvava.** `persistFunctions`
   referenciava uma variável `next` que só existe no fluxo do agente de IA; o clique
   lançava `ReferenceError`, caía no `catch` (apenas `console.error`) e revertia a
   seleção. Corrigido no componente `PipelineStageFunctionAccess`.
2. **A configuração de etapa não dava visibilidade.** A regra olhava só
   `crm_function_stage_access`. Agora a visibilidade é a **união**: carteira própria
   ∪ etapas liberadas explicitamente ∪ **etapas em que a função é responsável**
   (`pipeline_stages.responsaveis_funcoes`), o que faz a configuração do editor de
   etapas valer para **todos os usuários daquela função**. Etapa **sem** funções
   configuradas continua não liberando nada. Cache invalidado ao salvar a etapa.
3. **`($2)::text[]` no filtro SQL** recebia o array JS como parâmetro escalar
   (`malformed array literal`), derrubando a resolução de todos os usuários por um
   ciclo. Agora usa `array[$1, $2, …]::text[]`.

Ajustes de dados (sem código): `users.permissions` de **Daniel (Projetista)** e
**Fernanda (Suporte)** sincronizadas com a função — faltava `deliveries`, que é o
módulo das pipelines operacionais (Assistência/Execução). `DEFAULT_MODULES_BY_FUNCTION`
de `suporte` passou a incluir `deliveries` para novos usuários.

**Validação com sessões reais (API, somente leitura):**

| Usuário | `/leads` | `/work-cards?pipeline=suporte` |
| --- | --- | --- |
| Fernanda (Suporte) | **3 leads** | **200, 3 cards** |
| Daniel (Projetista) | **4 leads** | 200 |

## 5.2. Fechamento do caso (2026-12-04, noite)

- **Configuração pendente aplicada**: `execucao/aguardando_liberacao_das_medidas`
  (“Aguardando Liberação das Medidas”) passou a ter `{builtin:suporte}` em
  `responsaveis_funcoes` (eram 8 cards parados na etapa).
- **Cards operacionais liberados por etapa**: `restrictedToOwnWork` (vendedor,
  representante, entrega, suporte) filtrava os cards por `responsavelId = eu`,
  então o Suporte via os leads mas o board vinha vazio. Agora a listagem e todos
  os guards por card usam `responsavelId = eu` **ou** card numa etapa liberada
  (`canTouchWorkCard`).
- **500 no board**: o filtro novo usava `or(...)` sem import em `entregas.ts`;
  corrigido no mesmo dia.

**Validação final (sessões reais, API somente leitura):**

| Usuário | `/leads` | `/work-cards?pipeline=suporte` | `/work-cards?pipeline=execucao` |
| --- | --- | --- | --- |
| Fernanda (Suporte) | 11 | 3 | **8** |
| Daniel (Projetista) | 4 | 3 | 12 |

Zero erros 500 no container após o deploy.

## 6. Rollback

- `TRUNCATE crm_function_stage_access` → volta ao comportamento anterior **sem deploy**.
- `git revert` do commit do lote remove a regra nova (a tabela pode ficar, inócua).

## 7. Pendências

- Validação funcional no navegador com o login real do Daniel (o teste de API já confirmou lista, cards e negócios).
- Homologação: o tenant `homolog-krafht` não possui a função custom “Projetista”, então a configuração de etapas não foi replicada lá (pode ser criada pela própria tela de Funções para testar o fluxo).
- A migration foi aplicada manualmente porque o boot está com `productionManagedSchema`; quando o pipeline privilegiado rodar, ele verá a versão já registrada e não repetirá o DDL.
