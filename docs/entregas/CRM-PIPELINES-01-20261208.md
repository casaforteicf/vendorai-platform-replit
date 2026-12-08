# CRM-PIPELINES-01 — pipelines e etapas por tenant

Identificador: **CRM-PIPELINES-01** · versão 1 · data: 2026-12-08
Branch: `feat/crm-pipelines-tenant-20261208` (base `origin/main` `2b73de069`)
Estado: **implementado e validado tecnicamente** (testes + tsc + build da API + Vite build + migration aplicada em homologação) · PR **#4110** · commit `996696453`

## 1. Objetivo e escopo autorizado

Gestão de pipelines do CRM por tenant em **CRM → Negócios**, conforme solicitado:

| Controle | Entrega |
|---|---|
| Gerenciar pipelines | Lista, cria, renomeia, reordena, arquiva e restaura; mostra negócios/ativos/etapas por pipeline; abas recarregam após salvar |
| Configurar etapas | Diálogo mostra o nome da pipeline do tenant; etapas seguem editáveis (adicionar, renomear, reordenar, retirar) |
| Retirar etapa em uso | Calcula impacto real, exige etapa ativa de destino na mesma pipeline, mostra quantidade e move os registros na mesma transação |
| Arquivar pipeline | Oculta da navegação ativa, preserva negócios/etapas/histórico; com negócios ativos exige confirmação explícita com o impacto |
| Trocar de tenant | Queries e rascunhos são reiniciados pelo `tenantId`; diálogos fecham ao trocar |

Escopo funcional: **todos os tenants** (atuais e futuros) com acesso ao CRM. Nenhum tenant é tratado como exceção.

## 2. Diagnóstico do que existia

- As **6 abas eram fixas no frontend** (`PipelineNav.tsx`) e não havia tabela de pipelines por tenant; só as etapas eram configuráveis (`pipeline_stages.pipeline`).
- A `key` da etapa já era o identificador estável; não havia versão nem trilha de auditoria nas mudanças de etapa.
- `DELETE /pipeline-stages/:id` **bloqueava qualquer exclusão em uso** e proibia retirar etapas do sistema; não havia endpoint de impacto nem movimentação de registros.
- Reordenação de etapas fazia **dois PATCHs separados** (estado intermediário com ordens duplicadas em concorrência).
- Aprovação/permissão de configuração usava `isAdmin` local, sem um ponto único reutilizável.

## 3. Mudanças implementadas

### 3.1 Modelo e API

- Nova tabela **`crm_pipelines`** (`lib/db/schema/crm_pipelines.ts` + migration `202612081500_crm_pipelines.sql`): `tenant_id`, `key` estável, `label`, `ordem`, `is_system`, `archived_at/by`, `versao`, timestamps; índice único `(tenant_id, key)` e grant para `vendorai_app_login`. Sem RLS: como as demais tabelas do CRM, o isolamento é feito por `tenant_id` em toda consulta + checagem de acesso na rota (evita exigir `set_config('app.tenant_id')` em cada query).
- Provisionamento preguiçoso (`ensureTenantPipelines`): tenant novo recebe o padrão do CRM; tenant existente recebe as pipelines que já usa. Personalizações nunca são sobrescritas; renomear/reordenar não altera a `key`.
- Endpoints novos:
  - `GET /tenants/:tenantId/crm/pipelines?incluirArquivadas=1` — lista com impacto, catálogo e módulos disponíveis para criar;
  - `POST /tenants/:tenantId/crm/pipelines` — cria pipeline de um módulo ainda não provisionado (proteção contra corrida com `onConflictDoNothing` + 409);
  - `PATCH /tenants/:tenantId/crm/pipelines/:id` — renomear, reordenar, arquivar/restaurar; **controle otimista por `versao`** (409 em conflito); arquivamento com negócios ativos exige `confirmar:true` e devolve `impacto`;
  - `POST /tenants/:tenantId/crm/pipelines/reorder` — lista completa, transação única, idempotente.
- Etapas:
  - `GET /pipeline-stages/:id/impacto` — quantidade real de registros + destinos ativos;
  - `DELETE /pipeline-stages/:id` com `{destinoKey, confirmar}` — move negócios/cards/oportunidades **e** remove a etapa na mesma transação; `ganho` e `perdido` ficam protegidas; destino ganho/perdido é recusado;
  - `POST /pipeline-stages/reorder` — reordenação completa em transação;
  - auditoria em criar/editar/reordenar/retirar etapa.

### 3.2 Permissões e consistência

- `canManageCrmConfig` centraliza a permissão de gestão: **somente o administrador do tenant** (`tenant_admin` ou função `administrador` do próprio tenant). O super admin da plataforma mantém leitura, mas **não altera** pipeline/etapa de um tenant.
- Toda movimentação de etapa valida que o destino pertence ao **mesmo tenant e à mesma pipeline**.
- Auditoria gravada em `erp_auditoria` (mecanismo existente, `writeConfigurationAudit`) com tenant, usuário, IP, antes/depois e movimentações.
- `key` nunca muda: negócios, filtros, relatórios e automações continuam usando o identificador estável; renomear só troca o rótulo.

### 3.3 Frontend

- `PipelineNav` agora carrega as pipelines do tenant (`GET /crm/pipelines`) e monta as abas com rótulo/ordem do tenant; pipeline arquivada sai da navegação. Módulos ainda não provisionados continuam visíveis com o rótulo padrão (sem perder abas existentes).
- Novo **Gerenciar pipelines** (`CrmPipelineManager.tsx`): renomear inline, subir/descer, arquivar/restaurar com contagem de negócios, criar a partir dos módulos disponíveis.
- **Configurar etapas** exibe o nome da pipeline em edição; reordenação passou a usar o endpoint transacional; retirada de etapa abre diálogo com impacto e seletor de destino.
- Troca de tenant fecha diálogos e descarta rascunhos (`useEffect` por `tenantId`); cache do React Query é por tenant.

## 4. Critérios de aceite — situação

| # | Critério | Situação/evidência |
|---|---|---|
| 1 | Renomear/reordenar em 2 tenants, recarregar e confirmar independência | **Implementado**; persistência por `tenantId` + teste de montagem de abas por tenant. Homologação visual pendente |
| 2 | Criar, arquivar e restaurar pipeline; visibilidade, negócios e histórico | **Implementado**; arquivamento preserva dados, `incluirArquivadas` e restauração; teste de abas oculta arquivada |
| 3 | Renomear/mover etapa em uso, retirar com destino, migrar e auditar | **Implementado**; 9 testes de regras + transação de movimentação + auditoria |
| 4 | Perfil operacional opera negócios; API recusa configuração | **Implementado**; `canManageCrmConfig` testado (recusa vendedor/tenant_user, super admin e admin de outro tenant); escrita restrita ao admin do tenant |
| 5 | Demonstrar e submeter para aprovação antes de publicar | **PR #4110 aberto para aprovação**; demonstração visual em homologação pendente de deploy da branch |

## 5. Validação executada

| Verificação | Comando | Resultado |
|---|---|---|
| Testes de pipelines/permissões/retirada | `npx vitest run src/__tests__/crm-pipelines.test.ts` (API) | **12/12 passed** |
| Testes de abas por tenant | `npx vitest run src/lib/crm/pipeline-tabs.test.ts` (frontend) | **3/3 passed** |
| Typecheck API | `tsc -p tsconfig.launch-ci.json --noEmit` | **EXIT 0** |
| Build API (gate real) | `node ./build.mjs` | **EXIT 0** |
| Build frontend | `vite build` | **EXIT 0** |
| Migration em homologação e produção | `psql` em `vendorai-homolog-db` e `vendorai_migration_prepare` | **aplicada**; 11 colunas; `vendorai_app_login` lê e insere (teste com rollback) |
| Revalidação no merge com `origin/main` `78bcf8ea7` | `tsc` + `node build.mjs` | **EXIT 0** |

## 6. Migration e promoção (atenção)

A produção **não aplica migrations no boot** (schema gerenciado). Antes de publicar este lote:

1. aplicar `lib/db/migrations/202612081500_crm_pipelines.sql` no banco de produção com o pipeline privilegiado (mesmo SQL já validado em homologação);
2. só então promover o merge/deploy.

Sem a migration, a tela continua funcionando com as abas padrão (fallback), mas Gerenciar pipelines retorna erro até a tabela existir.

## 7. Pendências e riscos conhecidos

- **Demonstração visual** (prints de Gerenciar pipelines/Configurar etapas) depende de homologação da branch; não foi feita nesta sessão por não haver acesso autenticado ao app em ambiente de teste.
- Retirar uma etapa **do sistema que não seja entrada nem ganho/perdido** é permitido (com migração). A etapa de entrada (`novo`, `pedido_confirmado`, `chamado_cliente`, `aquecimento_lead`, `parceiro_identificado`, `identificada`) é protegida porque novos registros nascem nela. Automações que comparam a `key` literal deixam de disparar para aquela etapa — comportamento esperado ao retirá-la; ganho/perdido permanecem protegidas.
- `PATCH` de etapa não tem controle otimista por versão (apenas pipelines e reordenações têm); edições simultâneas de rótulo seguem “última grava vence”. Registrado como próximo passo.
- Nada foi mergeado nem publicado por este lote.

## 8. Arquivos principais

- `lib/vendor-brain/src/crm-pipelines.ts` (catálogo estável compartilhado)
- `lib/db/src/schema/crm_pipelines.ts`, `lib/db/migrations/202612081500_crm_pipelines.sql`
- `artifacts/api-server/src/lib/crm-pipeline-config.ts` (provisionamento, uso, permissão, movimentação)
- `artifacts/api-server/src/routes/crm_pipelines.ts`
- `artifacts/api-server/src/routes/pipeline_stages.ts` (impacto, retirada com destino, reorder, auditoria)
- `artifacts/frontend/src/components/CrmPipelineManager.tsx`
- `artifacts/frontend/src/components/PipelineNav.tsx`
- `artifacts/frontend/src/lib/crm/pipeline-tabs.ts`
