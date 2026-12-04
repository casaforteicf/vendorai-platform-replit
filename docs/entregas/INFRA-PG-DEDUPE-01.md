# INFRA-PG-DEDUPE-01 — Deduplicação de `pg`/`drizzle-orm` e lockfile consistente

| Campo | Valor |
|---|---|
| Identificador | INFRA-PG-DEDUPE-01 |
| Nome | Deduplicação de `pg` entre `lib/db` e `artifacts/arqdor-studio` |
| Versão | 1.0 |
| Data de atualização | 2026-12-04 |
| Estado | **Validado tecnicamente** (instalação congelada, `tsc` 0, build 0, testes). Sem merge nem deploy. |
| Branch | `fix/pnpm-pg-dedupe-20261204` (a partir de `feat/hotelaria-auditoria-h01-h08` @ `b14404be6`) |
| PR | [#4017](https://github.com/casaforteicf/vendorai-platform-replit/pull/4017), base `feat/hotelaria-auditoria-h01-h08` |

## Problema

1. O lockfile resolvia **duas cópias de `drizzle-orm`** por causa do peer `pg`
   diferente entre importadores:
   - `lib/db` declara `pg: ^8.20.0` → `drizzle-orm@0.45.2(...pg@8.20.0)`;
   - `artifacts/arqdor-studio` declara `pg: ^8.23.1` → `drizzle-orm@0.45.2(...pg@8.23.1)`.
   O TypeScript tratava `SQL`/`PgColumn` de cada cópia como tipos distintos e o
   `tsc` do `api-server` acusava **657 erros** em 32 arquivos — nenhum deles no
   código do lote HOT-AUD-01.
2. O lockfile estava **dessincronizado** com `artifacts/api-server/package.json`
   (`ffmpeg-static` declarado e ausente do lock), então
   `pnpm install --frozen-lockfile` falhava. Todos os agentes vinham instalando
   com `--no-frozen-lockfile`, gerando diffs de lock a cada sessão.

## Mudança

- `package.json` (raiz): `pnpm.overrides = { "pg": "8.23.1" }`.
  Alinha todo o workspace à versão já exigida pelo `arqdor-studio` e aceita pelo
  range de `lib/db` (`^8.20.0`).
- `pnpm-lock.yaml` regenerado: uma única entrada
  `drizzle-orm@0.45.2(@types/pg@8.20.0)(pg@8.23.1)` e `ffmpeg-static` presente
  no importador correto.

## Evidência

| Checagem | Resultado |
|---|---|
| `pnpm install --frozen-lockfile` | **EXIT 0** (antes falhava por lock desatualizado) |
| `node_modules/.pnpm/drizzle-orm@*` | **1** entrada (antes 2) |
| `tsc -p tsconfig.launch-ci.json --noEmit` (API) | **EXIT 0, 0 erros** (antes 657) |
| `node ./build.mjs` (API) | **EXIT 0** |
| Testes de API (A&B + MCP + tenant-key) | **65/65** |
| Testes frontend hotelaria/A&B | 110/110 |

Logs em `docs/evidencias/infra-pg-dedupe-20261204/`.

## Impacto

- Todos os pacotes que usam `pg` passam a rodar 8.23.1 (antes, dependendo do
  importador, 8.20.0). Mudança de patch/minor dentro do mesmo range; a API do
  driver não mudou. O `@types/pg` continua 8.20.0.
- O lockfile agora inclui dependências que já estavam declaradas
  (`ffmpeg-static`) e re-resolve alguns peers (`vitest`/`vite`); é o diff
  esperado de uma regeneração.
- Nenhum código de produto foi alterado.
- O `tsc` do frontend continua vermelho por erros próprios (377), em boa parte
  `TS6305` (libs `dist` não construídas) e `TS7006` (parâmetros implícitos). O
  `tsc --build` das libs para em `lib/vendor-brain/.../arqdor-concept-adapter.test.ts`
  (`TS2790`), pré-existente. **Fora deste lote.**

## Ordens de merge

Depende de `feat/hotelaria-auditoria-h01-h08` (PR #4016): o PR #4017 tem essa
branch como base para que o diff mostre só `package.json`, `pnpm-lock.yaml` e
a documentação. Sequência: revisar/mergear #4016 e depois #4017.

## Pendências

1. Corrigir o `TS2790` em `lib/vendor-brain` para liberar `tsc --build` das
   libs e, com isso, reduzir os `TS6305` do frontend (lote separado).
2. Rodar `pnpm install --frozen-lockfile` no pipeline/deploy para confirmar que
   o lock novo é o usado na imagem.
3. Depois do merge, reconferir `tsc` + `build.mjs` na main integrada
   (regra do guia: validar o resultado do merge, não só a branch).
