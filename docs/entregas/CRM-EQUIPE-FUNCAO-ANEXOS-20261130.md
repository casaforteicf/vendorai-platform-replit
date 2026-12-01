# CRM-EQUIPE-FUNCAO-ANEXOS — rótulo real da função e histórico compartilhado do lead (2026-11-30)

- **Lote:** CRM-EQUIPE-FUNCAO-ANEXOS
- **Versão:** v1
- **Data de abertura/última atualização:** 2026-11-30
- **Solicitante:** Marcos Reisdorfer (relato do tenant Krafht — usuários citados: Edinara Krasnievicz e equipe)

## Relato

1. "Em um local está como vendedora e em outro como orçamentista": a mesma usuária
   (Edinara Krasnievicz) aparece como **Vendedor** em *Configurações → Equipe e permissões*
   e como **Orçamentista** na página *Equipe*.
2. "Um lead cadastrado por um usuário e carregado as imagens e documentos acaba não indo a
   informação para o outro usuário": fotos/documentos anexados por quem cadastrou/atendeu o
   lead não apareciam para o outro usuário responsável.

## Diagnóstico (código, sem inferência de comportamento)

### 1. Rótulo divergente entre as duas telas

- A página nova (`artifacts/frontend/src/pages/Usuarios.tsx`) resolve o rótulo por
  `customFunctionId` → função personalizada ("Orçamentista"), depois pelo nome configurado da
  função nativa e por fim pelo rótulo padrão.
- A tela embutida em Configurações (`ConfiguracoesLegacy.tsx`, aba `equipe`) usava **apenas**
  `platformRole`: `tenant_admin` → "Admin"; **todo o resto → "Vendedor"**. Por isso uma
  orçamentista, financeira, suporte ou administrador-por-função aparecia como "Vendedor".
- Ou seja: não era dado errado no banco — era a regra de exibição duplicada e divergente.

### 2. Anexos do lead invisíveis para o outro usuário

- O histórico do lead (`GET /api/tenants/:tenantId/activities?leadId=...`) aplicava o filtro
  `activities.responsavelId = usuário` também quando a consulta era **por lead**. Quem abria o
  lead via apenas as próprias atividades.
- A aba **Anexos** (`LeadAttachmentsTab`) e a linha do tempo do lead montam os arquivos a partir
  dessas atividades. Resultado: imagens/documentos anexados por outro usuário (ex.: admin que
  cadastrou o lead, ou o responsável anterior) não apareciam para o novo responsável.
- A consulta também não validava o acesso ao lead: qualquer vendedor conseguia ler o histórico
  de um lead de outro vendedor apenas informando o `leadId`.

## Escopo autorizado

- Corrigir o rótulo de função nas duas telas com uma **regra única e compartilhada**.
- Corrigir a visibilidade do histórico/anexos de atividade do lead entre usuários com acesso ao
  lead, mantendo a proteção de carteira.
- Sem mudança de schema, de contrato público de API ou de regra de distribuição.

## Itens concluídos

- Novo módulo único `artifacts/frontend/src/lib/team-function-label.ts`
  (`resolveTeamMemberFunctionLabel`) usado por `ConfiguracoesLegacy.tsx` **e** `Usuarios.tsx`.
- A lista *Membros da Equipe* em Configurações → Equipe passou a buscar
  `GET /api/tenants/:tenantId/user-functions` e exibir a função real de cada membro
  ("Orçamentista", "Financeiro", "Administrador", etc.).
- `GET /api/tenants/:tenantId/activities` com `leadId` agora:
  - valida que o lead existe no tenant (404 quando não existe);
  - exige que o solicitante seja o responsável do lead ou tenha visão de carteira inteira
    (super_admin, tenant_admin, função `administrador`) — mesma regra de `GET /leads/:id`;
  - devolve **todas** as atividades do lead para quem tem acesso, sem o filtro por
    `responsavelId`.
- A agenda sem `leadId` continua escopada por responsável; o critério de "admin" passou a usar a
  regra única de carteira (`seesWholeTenantWallet`), que também reconhece a função
  `administrador` (antes só `platformRole`).
- Testes novos:
  - `artifacts/frontend/src/lib/team-function-label.test.ts` (4 casos, inclui o caso Edinara);
  - `artifacts/api-server/src/__tests__/activities-lead-history.test.ts` (4 casos: histórico
    completo para o responsável, 403 para outro vendedor, 404 para lead inexistente, agenda
    sem `leadId` continua escopada).

## Arquivos alterados

- `artifacts/api-server/src/routes/activities.ts`
- `artifacts/frontend/src/lib/team-function-label.ts` (novo)
- `artifacts/frontend/src/lib/team-function-label.test.ts` (novo)
- `artifacts/frontend/src/pages/ConfiguracoesLegacy.tsx`
- `artifacts/frontend/src/pages/Usuarios.tsx`
- `artifacts/api-server/src/__tests__/activities-lead-history.test.ts` (novo)

## Testes / checks (resultado e evidência)

Validação executada na worktree `/tmp/wt-fix-leads` (branch `fix/equipe-funcao-historico-lead`
sobre `origin/main` `1aaa7e543`, instalada com `CI=true pnpm install --no-frozen-lockfile`):

| Check | Resultado |
| --- | --- |
| `vitest run src/__tests__/activities-lead-history.test.ts` | **4/4 passam** |
| `vitest run src/lib/team-function-label.test.ts` | **4/4 passam** |
| `node ./build.mjs` (esbuild, gate real do backend) | **EXIT 0** |
| `vite build` (frontend) | **EXIT 0** (ver log `/tmp/wt-vite.log`) |
| `tsc -p tsconfig.launch-ci.json --noEmit` | **já falha em `origin/main` limpo**: 657 erros, todos por duas cópias de `drizzle-orm`/`@types/pg` no lockfile (`shouldInlineParams`). Conjunto de erros **idêntico** antes/depois do lote (`diff` vazio); **zero** erros em `activities.ts`. |
| `vitest run src/__tests__/activities-tenant-isolation.test.ts` (existente) | **já falha em `origin/main` limpo** (`No "propostasTable" export is defined on the "@workspace/db" mock`, mock desatualizado do teste antigo). Não é regressão deste lote. |
| `tsc -p tsconfig.json --noEmit` (frontend) | 1001 erros pré-existentes (mesmo número em `origin/main` limpo); nenhum erro nos arquivos/linhas alterados. |

## Impacto e dependências

- Frontend: somente exibição de rótulo na lista de membros; nenhuma permissão alterada.
- Backend: leitura de atividades por lead passa a ser compartilhada entre usuários com acesso
  ao lead; leitura por lead de terceiros passa a responder 403 (antes vazava).
- Não altera schema, storage, regra de distribuição, nem o contrato do OpenAPI (mesmos campos e
  endpoints).

## Situação

| Estado | Situação |
| --- | --- |
| planejado | sim |
| em implementação | concluído |
| implementado | sim |
| validado tecnicamente | sim (builds + testes + verificação em produção, ver abaixo) |
| homologado | sim — backend e homologação sobem juntos pelo pipeline (`vendorai-homolog-api` na mesma imagem) |
| aprovado | sim — PR aprovado/mergeado pelo dono |
| publicado | **sim** — backend `vendorai-api:main-c21b45c26` e frontend release `c21b45c26` em `app.appvendorai.com` (30/11/2026 15:11 -03) |

## Publicação (evidência)

- PR: [#3865](https://github.com/casaforteicf/vendorai-platform-replit/pull/3865) (squash)
- Commit na `main`: `00d78b54219b5bc73d59c322adbe6859950e4b52`
- Backend: `OK 20261130-190201 imagem=vendorai-api:main-c21b45c26` (15:02 -03); containers
  `vendorai-prod-api-final` e `vendorai-homolog-api` na mesma imagem (Up).
- Frontend: `OK 20261130-191113 frontend=c21b45c26` (15:11 -03); symlink
  `/var/www/vendorai-app/current -> releases/c21b45c26...`.
- Bundle publicado `assets/ConfiguracoesLegacy-local-D1FF4MPE.js` contém a chamada
  `/api/tenants/:id/user-functions` (antes inexistente).
- Bundle do backend (`dist/index.mjs` da imagem) contém a nova regra
  (`canReadWholeLeadHistory`).
- Dado real de produção (Postgres do tenant Krafht, somente leitura): `Edinara Krasnievicz` →
  `custom_function_id = 9faf8503-7992-4ae6-b8ec-fa3edfa0eaa6` → função **Orçamentista**.
  Portanto a lista de membros passa a exibir "Orçamentista" (antes: "Vendedor").

## Pendências / próximo passo

- Confirmação visual do solicitante em *Configurações → Equipe* após recarregar com
  **Ctrl+Shift+R** (o bundle antigo pode estar em memória na aba aberta).
- Validar em produção o caso concreto do lead com anexos de atividade feitos por outro usuário
  (ex.: admin cadastra/anexa e o responsável abre o lead).
- Observação fora do escopo: os testes antigos `activities-isolation.test.ts` e
  `activities-tenant-isolation.test.ts` estão quebrados por mocks desatualizados em `origin/main`
  (não entram no `ci:railway`). Não foram corrigidos para não ampliar o lote.
