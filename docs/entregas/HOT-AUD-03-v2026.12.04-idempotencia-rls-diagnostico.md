# HOT-AUD-03 — Convocação idempotente com 200 e diagnóstico da dívida de RLS

| Campo | Valor |
|---|---|
| Identificador | HOT-AUD-03 |
| Versão | 1.0 |
| Data de atualização | 2026-12-04 |
| Estado | Correção **validada tecnicamente** (tsc 0, build 0). Diagnóstico de RLS **sem migration aplicada**. |

## Objetivo

1. Fechar o ajuste pendente do HOT-AUD-02: repetição idempotente da convocação deve
   responder **200**, não 201.
2. Diagnosticar a dívida de RLS apontada no HOT-AUD-02 e decidir se cabe correção
   mecânica.

## Correção aplicada (200)

`POST /tenants/:tenantId/ab/extras/convocacoes` agora responde:

- `201` quando cria a convocação (`criado: true`);
- `200` quando devolve a existente (`criado: false`).

Arquivo: `artifacts/api-server/src/routes/ab_extras.ts`.

Validação: `tsc -p tsconfig.launch-ci.json --noEmit` **0 erros** e `node build.mjs`
**EXIT 0** no worktree limpo.

## Diagnóstico da RLS (produção, somente leitura)

`app_security.rls_coverage`: 511 tabelas com `tenant_id`. Situação:

| Grupo | Tabelas | Situação |
|---|---|---|
| Têm policy, mas com nome diferente de `vendorai_tenant_access` | **170** | funcionam, mas o gate `audit:rls:strict` não as reconhece |
| RLS ligada e **nenhuma** policy | **26** | só o dono lê; o runtime não acessa (ou o recurso está quebrado) |
| RLS **desligada** | **20** | tabelas de tenant totalmente abertas para o runtime |

As expressões das policies legadas **não são equivalentes** entre si. Exemplos reais:

- `tenant_id = app_security.current_tenant_id() OR app_security.is_super_admin()` — padrão canônico;
- `tenant_id = current_setting('app.current_tenant_id', true)` — **GUC com nome diferente** (`app.current_tenant_id` em vez de `app.tenant_id`): sob o runtime atual essas tabelas não devolvem linha;
- `true` — policy que libera tudo;
- `status = 'publicada' OR tenant_id = ...` — leitura pública intencional em tabela de conteúdo.

### Por que não aplicar uma migration mecânica

1. Políticas permissivas são combinadas com **OR**: acrescentar a canônica numa tabela que já
   tem `true` não restringe nada — daria falsa sensação de cobertura.
2. Liga RLS em 20 tabelas sem definir o acesso correto pode **quebrar** o runtime
   `vendorai_app_login` (que não é owner e não tem BYPASSRLS).
3. As 26 tabelas sem policy precisam de decisão caso a caso (algumas são auditoria global).

### Encaminhamento proposto

Lote próprio, em três passos:

1. Classificar as 216 tabelas (170+26+20) por módulo e por intenção de acesso;
2. Migration por grupo, com `DROP POLICY` das policies `true`/GUC antigo e criação das
   canônicas, validada em base isolada com a API rodando como `vendorai_app_login` (prova de
   que escrita/leitura continuam funcionando);
3. Rodar `audit:rls:strict` até verde e só então publicar.

## Evidência

Consultas somente leitura em `vendorai_migration_prepare`, em 04/12/2026. Nenhuma policy
alterada em produção.
