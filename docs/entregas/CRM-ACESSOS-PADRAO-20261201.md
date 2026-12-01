# CRM-ACESSOS-PADRAO — padrão por função aplicado no servidor e editável pelo admin (2026-12-01)

- **Lote:** CRM-ACESSOS-PADRAO
- **Versão:** v1 (publicada)
- **Solicitante:** Marcos Reisdorfer — "podemos padronizar os acessos… e pode alterar a configuração depois?
  onde o admin pode definir o acesso de cada um, sabendo que esse é o padrão mas se quiser alterar ele pode"

## Regra final

1. **Padrão por função** é o ponto de partida (mapa único, espelhado em `lib/module-access.ts` no backend e
   `lib/moduleAccess.ts` no frontend).
2. **`users.permissions = null` agora significa "segue o padrão da função"** — antes o null **liberava
   todos os módulos no servidor** (a UI mostrava o padrão, mas a API não bloqueava nada). Era a falha real.
3. **O admin pode alterar por usuário** na aba **Acessos** (Usuários → Editar usuário → Acessos): o que ele
   marcar/desmarcar é salvo como permissão explícita e passa a valer no lugar do padrão.
4. **O padrão em si é editável por função** em **Usuários → Funções** (funções nativas podem ser editadas e
   restauradas ao padrão; funções personalizadas têm o próprio conjunto).
5. Novo botão **"Padrão da função"** na aba Acessos volta o usuário para o conjunto recomendado da função.

## Efeito nos tenants atuais (levantado antes da mudança)

Usuários sem permissão explícita (`permissions = null`) — 12 contas em 9 tenants:

| Tenant | Usuário | Função | Efeito |
|---|---|---|---|
| CasaForteICF | Emerson, Rafaela | administrador | sem mudança (padrão = todos os módulos) |
| appvendor.ai | Ricardo | vendedor | passa a ver o padrão de vendedor (não mais tudo) |
| appvendor.ai | Suporte | suporte | passa a ver o padrão de suporte |
| demais 7 | donos `tenant_admin` | — | sem mudança (admin ignora módulos) |

Nenhum cliente operacional perde acesso indevidamente: os únicos afetados são contas internas de teste.

## O que mudou no código

- `artifacts/api-server/src/lib/module-access.ts` (novo): mapa `DEFAULT_MODULES_BY_FUNCTION`,
  `defaultModulesForFunction()` (com módulo de farmácia por vertical) e `resolveModulePermissions()`.
- `middlewares/auth.ts` (`enforceModulePermission`): usa as permissões efetivas (explícitas **ou** padrão da
  função + vertical do tenant) em vez de pular a checagem quando `permissions = null`.
- `pages/Usuarios.tsx`: botão **Padrão da função** + texto explicando que o padrão vem marcado e que a
  alteração manual vale só para aquele usuário.

## Validação

- API: `node ./build.mjs` **EXIT 0**.
- Frontend: `vite build` **EXIT 0**.
- **Testes automáticos** (`src/__tests__/module-access.test.ts`, vitest): **8/8 passando** —
  vendedor (tem leads/deals, não tem ERP), financeiro (tem ERP, não tem leads/conversas), suporte
  (conversas + base de conhecimento, sem negócios), entrega (entregas, sem leads), administrador (todos),
  farmácia por vertical, permissão explícita vencendo o padrão e `permissions = null` seguindo a função.
- Em produção (release `e78a58bfa`): `GET /tenants/<casa-forte>/deals` para usuária `administrador` sem
  permissão explícita → **200** (padrão = todos os módulos); `GET /tenants/<krafht>/deals` para a Edinara
  (permissões explícitas) → **200**. Botão **"Padrão da função"** publicado no chunk de Usuários.

## Onde o admin altera depois

| O que | Onde |
|---|---|
| Módulos **de uma pessoa** | Usuários → linha do usuário → Editar → aba **Acessos** (marcar/desmarcar) |
| **Padrão de uma função** (vale para todos daquela função que estão em "padrão") | Usuários → **Funções** → editar a função (nativa ou personalizada) |
| Voltar um usuário ao recomendado | Botão **"Padrão da função"** na aba Acessos |
| Recebe lead automático / território | Usuário → aba **Distribuição** |

## Publicação

- PRs: [#3911](https://github.com/casaforteicf/vendorai-platform-replit/pull/3911) (padrão no servidor + UI)
  e [#3912](https://github.com/casaforteicf/vendorai-platform-replit/pull/3912) (testes).
- Commits: `85a9c73fc` e `e78a58bfa`. Deploy: API + frontend na release `e78a58bfa` (01/12/2026 ~14:07 -03).

## Pendências

- Ajustar a **matriz** em si (quais módulos cada função leva) é uma decisão de produto: hoje o padrão
  continua o mapa atual. Quando o solicitante aprovar a tabela apresentada, é uma alteração de uma linha no
  mapa (frontend + backend) e vale para quem está em "padrão".
