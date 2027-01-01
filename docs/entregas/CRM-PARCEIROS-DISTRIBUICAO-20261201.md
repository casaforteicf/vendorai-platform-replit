# CRM-PARCEIROS-DISTRIBUICAO — enviar lead para empresa parceira no cadastro (2026-12-01)

- **Lote:** CRM-PARCEIROS-DISTRIBUICAO
- **Versão:** v1
- **Data de abertura/última atualização:** 2026-12-01
- **Solicitante:** Marcos Reisdorfer (print do modal *Qualificação cadastral* → campo **Responsável**, tenant Krafht)

## Relato

"Em distribuir os contatos precisa opção de buscar as empresas parceiras para enviar o lead."

No campo **Responsável** do novo lead só apareciam usuários internos e, quando configuradas, funções
externas criadas à mão em *Usuários → Funções*. As empresas vinculadas em
*Configurações → Empresas representantes* (parcerias comerciais) não apareciam.

## Diagnóstico (dados reais, não inferência)

1. **Banco de produção** (`vendorai-prod-db`, somente leitura): o tenant Krafht
   (`251bd295-39f9-49bf-a12b-4b3e3d763798`) tem **1 parceria ativa** com a Windoor Representações
   (`ad0ca98d-…`, código `VAI-000007`, `relationship_type = representante_comercial`).
2. O mesmo tenant tem **0 funções `external_company`** em `tenant_user_functions`.
3. O seletor antigo montava o grupo "Empresas representantes" **apenas** a partir dessa tabela de
   funções (com permissão `leads`). Como a parceria não cria função automaticamente, o grupo ficava
   vazio e a empresa parceira era invisível no cadastro.
4. O `Select` antigo também não tinha busca: com 12+ usuários, achar a empresa/parceiro exigia rolar
   a lista inteira.

Conclusão: faltavam duas coisas — (a) a parceria comercial aparecer como candidata a receber o lead
e (b) busca por texto no campo Responsável.

## Escopo autorizado

- Listar as empresas parceiras (parcerias comerciais ativas da própria empresa) no campo
  **Responsável** do novo lead, com busca por nome/código.
- Garantir, no envio do lead, a função externa que o motor de distribuição já usa
  (`representativeFunctionId`), sem exigir configuração manual prévia em *Usuários → Funções*.
- Sem alterar a regra de distribuição automática, permissões de acesso a leads ou contratos
  públicos existentes.

## Itens concluídos

### Backend (`commercial_partnerships.ts`)

- `GET /api/tenants/:tenantId/lead-assignment/partners` — lista as parcerias ativas em que o tenant é
  **dono** e o tenant parceiro está ativo, devolvendo `partnerName`, `partnerTenantCode`,
  `relationshipType`, `distributionMode`, `functionId` (quando já existe função externa elegível) e
  `leadAssignmentEnabled`. Protegido por `requireSameTenanOrSuperAdmin` + checagem de tenant.
- `POST /api/tenants/:tenantId/lead-assignment/partners/:partnershipId` — **idempotente**: garante a
  função `external_company` vinculada ao tenant parceiro com a permissão `leads`.
  - Se já existe função elegível, apenas devolve o `functionId`.
  - Se existe função sem a permissão `leads`, acrescenta a permissão.
  - Se a função estava desativada (`lead_assignment_enabled = false`, que bloqueia até a escolha
    manual), volta para `null` — passa a aceitar atribuição manual **sem** entrar no rodízio.
  - Se não existe, cria com `lead_access_scope = assigned`, `representative_user_ids` da parceria e
    `lead_assignment_enabled = null` (manual).
  - Restrito a administrador do tenant (`canManageOwnerTenant`); parceria/tenant inativos retornam
    404/422 com mensagem.

### Frontend

- Novo componente `LeadAssigneePicker` (Popover + Command) com busca que ignora acentos e maiúsculas,
  agrupada em: Distribuição, **Empresas parceiras**, Empresas representantes, Recebem leads
  automáticos, Só atribuição manual e Inativos (desabilitados).
- O campo **Responsável** do `NewLeadDialog` passou a usar o picker; a empresa parceira aparece com o
  rótulo "pronta para receber o lead" (função já existe) ou "vínculo criado ao salvar o lead".
- Ao salvar um lead com empresa parceira selecionada, o frontend chama o endpoint de garantia e usa o
  `functionId` retornado em `representativeFunctionId`; falha exibe toast e aborta o cadastro.
- Empresa parceira e empresa representante ligadas ao mesmo tenant não aparecem duplicadas.
- Texto de ajuda do campo explica a diferença entre usuário, empresa parceira, empresa representante
  e distribuição automática.

## Arquivos alterados

- `artifacts/api-server/src/routes/commercial_partnerships.ts`
- `artifacts/frontend/src/components/NewLeadDialog.tsx`
- `artifacts/frontend/src/components/LeadAssigneePicker.tsx` (novo)
- `artifacts/frontend/src/components/LeadAssigneePicker.test.tsx` (novo)
- `docs/entregas/CRM-PARCEIROS-DISTRIBUICAO-20261201.md` (este arquivo)

## Testes / checks (resultado e evidência)

Executados na worktree `.worktrees/crm-distribuir-parceiros` (branch `feat/crm-distribuir-parceiros`,
base `origin/main` = `056563d58`):

| Check | Comando | Resultado |
| --- | --- | --- |
| Gate real do backend (esbuild) | `node ./build.mjs` | **EXIT 0** (`dist/index.mjs` gerado) |
| tsc do backend (subconjunto) | `tsc -p tsconfig.launch-ci.json --noEmit` | **659 erros, idêntico ao baseline sem a mudança** (conferido com `git stash`); 0 erros nos arquivos alterados. Erros vêm do ambiente de instalação (duplicidade `drizzle-orm`/`pg`), não do lote |
| Testes do picker | `vitest run src/components/LeadAssigneePicker.test.tsx` | **6/6 passando** (busca sem acento, código do tenant, combinação de termos, grupos, seleção de parceira, inativo bloqueado) |
| Build do frontend | `pnpm run build` | **EXIT 0** + `audit:bundle` OK em todos os limites |
| Auditoria de UI | `node ./scripts/audit-ui-integrity.mjs` | **193/65/8 com e sem a mudança** (gate já bloqueado na main; zero regressão do lote, conferido com `git stash`) |
| tsc do frontend | `tsc -p tsconfig.json --noEmit` | **1005 erros pré-existentes** (TS6305 do `lib/api-client-react` e afins); **0 erros** em `LeadAssigneePicker.tsx` e nas linhas alteradas do `NewLeadDialog` |

### Validação funcional real

1. **GET em dados de produção (somente leitura)** — API local apontada para o banco de produção com
   `default_transaction_read_only=on`, token do admin do tenant Krafht:
   `GET /api/tenants/251bd295-…/lead-assignment/partners` → **200** com
   `{"partnerName":"Windoor Representações","partnerTenantCode":"VAI-000007","functionId":null}`.
2. **Ensaio de escrita em transação com `ROLLBACK` no banco de produção** — insert da função externa
   com os mesmos valores do handler: **1 linha**, elegível pela regra `validateRepresentativeFunction`
   (`permissions @> ["leads"]`, `lead_assignment_enabled IS NOT FALSE`); `ROLLBACK` confirmado (nenhuma
   linha persistida).
3. **Teste HTTP ponta a ponta em banco descartável** (`crm_parceiros_test`, criado no container de
   homologação a partir do schema de produção e removido ao final):
   - `GET .../lead-assignment/partners` → 200, parceira com `functionId: null`;
   - `POST .../lead-assignment/partners/test-partnership` → **201** `created: true`;
   - segundo `POST` → **200** `created: false` (idempotente);
   - `GET` após o POST → `functionId` preenchido;
   - `POST /api/leads` com esse `representativeFunctionId` → **201**, lead com `assignedTo: null` e
     `representativeFunctionId` da parceira, negócio automático criado em `em_aquecimento`.
4. **Banco descartável removido** (`dropdb crm_parceiros_test`) e servidor local encerrado; nenhum
   dado de teste ficou em produção ou homologação.

### Limitações registradas

- O banco de **homologação** está com schema atrás de produção (`tenant_user_functions` sem a coluna
  `lead_assignment_enabled`). Por isso o teste HTTP foi feito no banco descartável com o schema de
  produção, e não no banco de homologação existente. O deploy de homologação aplica migrations pelo
  pipeline; ainda assim, a divergência fica registrada para conferência.
- A empresa parceira recebe o **lead** (responsabilidade via `representativeFunctionId`), mesma
  semântica da opção "Empresa representante" que já existia. Compartilhar o **negócio** com a parceira
  continua sendo a ação explícita de *compartilhar com parceiro*, que faz o handoff de etapa/comissão.
  Não houve mudança nesse fluxo.

## Impacto e dependências

- Dois endpoints novos; nenhum contrato existente alterado.
- Cria/atualiza registros em `tenant_user_functions` somente quando um admin envia um lead para uma
  parceira (idempotente e restrito ao tenant).
- Não altera quem entra no rodízio automático: a função criada nasce com
  `lead_assignment_enabled = null`.
- Sem mudança de schema/migration.

## Estados

| Estado | Situação |
| --- | --- |
| planejado | sim |
| em implementação | concluído |
| implementado | sim |
| validado tecnicamente | sim (build, testes, auditoria sem regressão e teste HTTP ponta a ponta em banco descartável com schema de produção) |
| homologado | pendente — homologação depende de deploy do merge (banco de homologação desatualizado, ver limitações) |
| aprovado | pendente do solicitante |
| publicado | pendente de merge/deploy (política: produção imutável até promoção) |

## Pendências / próximo passo

- Revisar e mergear o PR para o auto-deploy (backend + frontend) e validar em homologação.
- Depois do deploy, no tenant Krafht o campo Responsável deve exibir **Windoor Representações** em
  "Empresas parceiras" mesmo sem função externa criada; ao salvar o primeiro lead para ela, a função
  passa a existir em *Usuários → Funções*.
- Decisão futura (fora deste lote): incluir empresas parceiras no rodízio automático e/ou compartilhar
  o negócio automaticamente no envio.

## Rastreabilidade

- Branch: `feat/crm-distribuir-parceiros`
- Commit da implementação: `44f96e17a` (`feat(crm): empresas parceiras buscaveis no responsavel do novo lead`)
- PR: [#3918](https://github.com/casaforteicf/vendorai-platform-replit/pull/3918) (aberto, aguardando revisão/merge)
- Rebase sobre `main` `9a483fe98` (apenas `BriffingPrint.tsx` e doc de CRM mudaram desde a base); gates
  revalidados no resultado do rebase: `node build.mjs` EXIT 0 e `pnpm run build` EXIT 0.
