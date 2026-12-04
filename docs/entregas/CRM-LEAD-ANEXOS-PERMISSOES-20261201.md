# CRM-LEAD-ANEXOS-PERMISSOES — fim dos avisos de acesso na aba de arquivos (2026-12-01)

- **Lote:** CRM-LEAD-ANEXOS-PERMISSOES
- **Versão:** v1 (publicada)
- **Solicitante:** Marcos Reisdorfer (print do toast "Alguns dados não puderam ser carregados —
  Atividades: Access denied to this lead • Execução: MODULE_ACCESS_DENIED")

## Causa (dois erros distintos, um só print)

Depois de liberar a leitura do lead para quem responde pelo **negócio** (lote
CRM-LEAD-RESPONSAVEL-ACESSO), a aba **Anexos do cliente** passou a abrir e a carregar os blocos que antes nem
eram pedidos. Dois deles ainda negavam:

1. **Atividades — `Access denied to this lead`**: a rota `GET /tenants/:id/activities?leadId=…` decidia o
   histórico só por `lead.assignedTo === usuário`; responsável do **negócio** não era aceito.
2. **Execução — `MODULE_ACCESS_DENIED`**: os cards operacionais (`work-cards`) são do módulo **Entregas**;
   a usuária não tem esse módulo, mas o frontend chamava a API de qualquer forma e transformava o 403 em
   toast de erro.

## O que mudou

**Backend** (`routes/activities.ts`): o histórico do lead agora aceita também quem é responsável por um
negócio daquele lead (mesmo helper `userOwnsDealForLead` usado em `GET /leads/:id`) — coerente com a regra
já documentada no próprio arquivo ("quem tem acesso ao lead enxerga todo o histórico dele").

**Frontend** (`components/leads/LeadAttachmentsTab.tsx`):
- não chama `work-cards` quando o usuário não tem o módulo **Entregas** (sem request, sem 403);
- separa falha de **permissão** de falha real de carregamento: 403 não vira mais toast de erro — aparece um
  aviso discreto "Algumas partes deste lead não estão liberadas para o seu acesso";
- erros reais continuam aparecendo como antes.

## Validação

- API: `node ./build.mjs` **EXIT 0**; frontend: `vite build` **EXIT 0**.
- Verificação em produção após deploy (sessão da Edinara, somente GET):
  - `GET /tenants/<krafht>/activities?leadId=02070e02…` → esperado **200**;
  - `GET /tenants/<krafht>/work-cards?leadId=…` continua **403** (correto: sem módulo Entregas), mas o
    frontend não chama mais essa rota para ela.

## Publicação e verificação em produção

- PR: [#3914](https://github.com/casaforteicf/vendorai-platform-replit/pull/3914) — commit `07ac8c4c7`.
- Deploy: API `07ac8c4c7` (17:32) e frontend `056563d5` (17:52).
- Testes com a sessão da Edinara (somente GET):
  - `GET /tenants/<krafht>/activities?leadId=02070e02…` → **200** (antes 403);
  - `GET /tenants/<krafht>/work-cards?…` → **403** continua correto (sem módulo Entregas) e o frontend
    **não faz mais essa chamada** para ela;
  - navegação real na Central de Trabalho do lead: nenhum toast de erro de carregamento.

## Pendências

- Se a empresa quiser que ela **veja** a execução (cards de entrega) do negócio, basta liberar o módulo
  **Entregas** em Usuários → Acessos (ou no padrão da função), sem nova alteração de código.
