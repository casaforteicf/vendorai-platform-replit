# CRM-ANEXOS-ACESSO-20261202 — Upload de anexo falhava com "Access denied to this lead"

- **Lote:** CRM-ANEXOS-ACESSO-20261202
- **Versão:** v1 (2026-12-02)
- **Origem:** tela de Anexos do lead no CRM (foto enviada pelo usuário, 02/12 15:28)
- **Branch:** `feat/crm-anexos-acesso-20261202`
- **Estado:** implementado e validado tecnicamente (build com gate tsc + testes). Não publicado.

## 1. Sintoma

Na aba **Anexos do cliente** → `Importar arquivo`, o toast aparecia:

> **Falha no upload** — "Access denied to this lead"

**Decisão do dono (02/12/2026):** dentro da empresa o CRM é colaborativo — **qualquer
usuário ativo** abre qualquer lead e **anexa arquivos em qualquer lead**. A fronteira
entre empresas continua valendo, e a carteira continua limitando a **lista** e a
**edição de dados do lead** (etapa, responsável, etc.).

## 2. Diagnóstico (com evidência de produção)

Log de produção, 02/12 (mesmo minuto do print):

```
GET  /api/tenants/251bd295-.../leads/25f0d883-.../intelligence  -> 404   (repetido)
PATCH /api/leads/25f0d883-c9b7-4fe3-a5a4-4c88dd10c347          -> 403
```

O lead pertence ao tenant `251bd295` e está atribuído a outro usuário
(`krafhtpvc@gmail.com`). A regra de carteira do CRM (só administrador vê a base
inteira; os demais veem apenas o que está atribuído a eles) **negou a escrita** —
comportamento previsto. O que estava errado era o caminho até a falha:

1. **O arquivo era enviado ao storage antes da checagem de permissão.**
   O fluxo é `POST /storage/uploads/request-url` → `PUT` no storage → `PATCH /leads/:id`.
   A permissão só era avaliada no `PATCH`, ou seja, **depois** de subir o binário:
   toda tentativa negada deixava um **objeto órfão no R2**, sem nenhum registro que o referencie.
2. **A mensagem era em inglês, sem motivo e sem ação** (`Access denied to this lead`),
   sem log do motivo no servidor.
3. A tela não distinguia "lead de outra empresa" de "lead de outro responsável".

## 3. Correção

### 3.0 Política nova: colaboração dentro do tenant

| Operação | Antes | Agora (02/12) |
|---|---|---|
| Anexar arquivo em lead de outro responsável | 403 (só dono ou administrador) | **liberado para qualquer usuário do tenant** |
| Abrir o detalhe do lead por link | 403 para quem não é dono | **liberado no tenant** (a lista continua na carteira) |
| Inteligência do cliente no lead | 404 para quem não é dono | **liberado no tenant** |
| Editar dados do lead (etapa, responsável, valores) | carteira | **continua na carteira**; reatribuir é só administrador |
| Lead de outra empresa | só via empresa representante / negócio compartilhado | **inalterado** |

### 3.1 Regra única de escrita (`src/lib/lead-access.ts`)

Nova lib com a decisão de escrita do lead, usada por **todos** os pontos que precisam dela:

```ts
decideLeadWriteAccess(req, lead)   // puro, sem efeito colateral
resolveLeadWriteAccess(req, leadId) // carrega o lead e decide
```

Regras (idênticas às que existiam em `routes/leads.ts`, agora em um só lugar):
1. `super_admin` escreve em qualquer lead;
2. mesmo tenant: quem enxerga a carteira inteira (`super_admin`, `tenant_admin`,
   `userFunction: "administrador"`) escreve; os demais só no próprio lead;
3. outro tenant: apenas com vínculo de empresa representante com permissão `leads`
   e o lead ligado àquela função (`findRepresentativeLeadAccess`, movida para cá —
   o `leads.ts` passou a importar em vez de duplicar).

Respostas negadas passaram a ter código e mensagem acionável:

| Código | HTTP | Mensagem |
|---|---|---|
| `LEAD_NOT_FOUND` | 404 | Lead não encontrado. |
| `LEAD_OTHER_TENANT` | 403 | Este lead pertence a outra empresa. Troque para a empresa responsável para trabalhar nele. |
| `LEAD_OUTSIDE_WALLET` | 403 | Este lead está com outro responsável. Peça a transferência para o seu nome ou fale com um administrador para editar anexos e dados. |

### 3.2 Fail-fast no upload (`routes/storage.ts`)

`POST /storage/uploads/request-url` aceita `leadId` opcional e, quando presente,
aplica `resolveLeadWriteAccess` **antes de gerar a URL assinada**. Consequência:
sem permissão, **nenhum byte é enviado** — fim do objeto órfão.

Também grava `warn` com `userId`, `leadId` e o código do motivo.

### 3.3 Frontend (`LeadAttachmentsTab`)

O pedido de URL agora envia `leadId`. A mensagem que aparece no toast passa a ser a
do servidor (em português, com o motivo). Nenhuma regra de permissão foi duplicada
no cliente.

## 4. Validação

| Gate | Resultado |
|---|---|
| `node build.mjs` (esbuild) | **EXIT 0** |
| `docker build` com gate `tsc` + esbuild | **EXIT 0** |
| `vitest` — `lead-access.test.ts` (novo, 8 casos) | **8/8 passam** |
| `vitest` — `crm-visibility.contract.test.ts` | **3/3 passam** (contrato atualizado: escrita não pode ter guarda divergente) |
| `vitest` — `storage-isolation.test.ts` | 5/8 passam; **3 falhas pré-existentes** (idênticas na base sem este lote, confirmado por `git stash`) |

## 5. Achados que NÃO foram corrigidos

1. **`GET /tenants/:tenantId/leads/:leadId/intelligence` responde 404 quando o usuário
   não tem acesso ao lead** (deveria ser 403). O frontend fica em polling e gera 404
   repetidos no log. Mudar o status pode afetar clientes; fica para lote próprio com
   decisão de contrato.
2. **Sem limpeza de órfãos retroativos**: objetos já enviados por tentativas negadas
   continuam no R2. Precisa de um relatório `storage × banco` para reconciliar com
   segurança (mesma cautela do backlog dos 43 assets da auditoria de Marketing).
3. ~~Regra de carteira bloqueando anexo de lead alheio~~ — **alterado nesta versão**:
   anexo e leitura de lead passaram a ser colaborativos dentro da empresa (§3.0).
   Restam na carteira: a lista de leads e a edição de dados do lead.

## 6. Situação

- Implementado: sim. Validado tecnicamente: sim. Homologado: conforme §4.
- Aprovado/publicado: **não** — aguarda merge do PR.
- Produção: intocada por este lote.

## 7. Atualização

2026-12-02 — criação do lote a partir do print do usuário e do log de produção.
2026-12-02 (v2) — política colaborativa dentro do tenant aplicada a anexo e leitura de lead, a pedido do dono.
