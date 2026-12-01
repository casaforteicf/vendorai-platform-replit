# CRM-LEAD-RESPONSAVEL-ACESSO — responsável no cadastro e acesso ao lead do negócio (2026-12-01)

- **Lote:** CRM-LEAD-RESPONSAVEL-ACESSO
- **Versão:** v1 (publicada)
- **Solicitante:** Marcos Reisdorfer — "ela não tem a opção de definir o responsável pelo lead no cadastro e
  também quando o lead vem de outro usuário fica com a tela parecendo que tá sem as informações"

## Cenário real (Krafht)

- Usuária **Edinara Krasnievicz** (`edi@krafht.com.br`) — `member`, função `outro`,
  permissões `dashboard, leads, deals, agenda, conversations, proposals, prospector` (sem `leads:view_all`).
- Lead **DARCI SIMON** (`02070e02…`) está com **Roberto Vendas**; o **negócio** do mesmo cliente
  (`1f83d8e9…`) está com a **Edinara**.
- Resultado: o kanban mostrava o card do negócio dela, mas com "Cliente não informado" e, ao abrir,
  "Lead não encontrado." — a tela parecia sem as informações.

## Causa

1. O campo **Responsável** do cadastro de lead era renderizado apenas para administrador
   (`{isAdmin && …}`) e a lista usava a rota administrativa de usuários, restrita a admin —
   então quem não é admin não tinha como escolher o responsável.
2. O backend **forçava** o vendedor a ficar com o lead que cadastrava (regra `isSellerCreator`),
   ignorando qualquer escolha.
3. O acesso ao lead (`canAccessLead`) só liberava para super admin, quem tem `leads:view_all`
   ou o **responsável do lead** — quem é responsável apenas pelo **negócio** ficava de fora,
   mesmo precisando do cliente para trabalhar.

## O que mudou

**Backend**
- `POST /api/leads`: a escolha explícita de responsável tem prioridade para **qualquer** criador
  (antes de a regra de vendedor entrar). Sem escolha, o comportamento antigo continua:
  vendedor fica com o lead; demais caem na distribuição automática.
  Quem não é admin só pode direcionar para alguém **habilitado a receber leads** (erro 422 caso contrário).
- `canAccessLead`: agora também libera quando o usuário é **responsável por um negócio** daquele lead
  (mesmo tenant), além das regras anteriores.
- Nova rota `GET /api/tenants/:tenantId/assignable-users` (qualquer usuário do tenant): devolve só
  `id, name, email, active, platformRole, userFunction, leadAssignmentEnabled` dos ativos — o suficiente
  para o seletor, sem expor telefone/permissões como a rota administrativa.

**Frontend**
- `NewLeadDialog`: campo **Responsável** aparece para todos; para quem não é admin a equipe vem da rota
  enxuta, com o próprio usuário pré-selecionado.
- Depois de cadastrar um lead para **outra pessoa**, o app volta para `/leads` com o aviso
  "Lead criado e atribuído a …" em vez de abrir um detalhe que daria "não encontrado".
- `LeadDetail` e `LeadWorkspace`: quando o acesso é negado (403) a tela agora diz
  **"Este lead é de outro responsável"** + o que fazer (pedir transferência), em vez de
  "Lead não encontrado".

## Publicação e validação em produção

- PRs: [#3904](https://github.com/casaforteicf/vendorai-platform-replit/pull/3904) (responsável no cadastro,
  acesso por negócio, rota enxuta) e
  [#3907](https://github.com/casaforteicf/vendorai-platform-replit/pull/3907) (correção do `GET /leads/:id`,
  que fazia a checagem inline e não usava `canAccessLead`).
- Commits na `main`: `6b3801856` e `e1cd6860a`. Deploy: API + frontend na release `8ecd97f73`
  (01/12/2026 ~11:30 -03).
- API (gate real `node build.mjs`): **EXIT 0**; frontend `vite build`: **EXIT 0**.
- Testes **em produção**, sessão da própria Edinara (somente GET):
  - `GET /api/tenants/<krafht>/assignable-users` → **200** (equipe listada);
  - `GET /api/leads/02070e02…` (lead do Roberto, negócio dela) → **200** com os dados do cliente
    (antes: `403 Access denied to this lead`);
  - campo **Responsável** aparece no "Novo lead" com **Edinara** pré-selecionada
    (`edi-campo-responsavel.png`);
  - Central de Trabalho abre o negócio com os dados do lead (`edi-lead-do-negocio.png`).

## Pendências

- A tela de cadastro agora permite escolher qualquer usuário do tenant; se a empresa quiser restringir
  quem pode atribuir (ex.: só coordenador), o caminho é uma permissão dedicada (`leads:assign`).
