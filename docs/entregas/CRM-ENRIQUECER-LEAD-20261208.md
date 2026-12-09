# CRM-ENRIQUECER-LEAD-01 — buscar dados do lead (CNPJ, site, Google e Instagram)

Data: 2026-12-08 · versão 1.0 · módulo CRM → Lead → “Editar cadastro do lead”

## Objetivo

O cadastro do lead só tinha o que o vendedor digitasse (ou o que o Prospector trouxe na criação). Este lote dá um botão **Buscar dados** no formulário que consulta fontes públicas e **preenche só os campos vazios**, com evidências e origem de cada dado — o usuário revisa antes de salvar.

## Diagnóstico medido (não suposto)

Testes executados diretamente na VPS de produção (`31.220.96.205`), de dentro do container da API em 08/12/2026:

| Fonte | Resultado real | Consequência |
|---|---|---|
| Google Places API (chave atual) | **403 PERMISSION_DENIED** | Não dá para usar Places como fonte principal em produção |
| BrasilAPI `/api/cnpj/v1` | **403** no IP da VPS (429 no IP local) | Precisa de fallback de CNPJ |
| minhareceita.org | **200** | Fonte de CNPJ (mesmo schema da BrasilAPI) |
| receitaws.com.br | **200** | Fonte de CNPJ (schema próprio, mapeado) |
| publica.cnpj.ws | **200** | Fonte de CNPJ (schema próprio, mapeado) |
| Instagram público (`instagram.com/<perfil>`) | **302** para login | Não dá para ler seguidores/bio sem API |
| Instagram `i.instagram.com/api/v1/...` | **404** (login wall) | Idem |
| Google HTML (`google.com/search`) | 200, **sem resultados** (página de consentimento) | Scrape HTTP não serve |
| Bing/DDG HTML | 200 com resultados irrelevantes / 202 challenge | Não usar |
| Browser fleet (`BROWSER_CDP_URL` setado, container `vendorai-prod-browser` up) | disponível | Caminho para busca real no Google |

Também foi encontrado um problema de produto no mesmo formulário: os **“Dados adicionais” nunca eram salvos** — o front calculava o metadata e o `PATCH /leads/:id` bloqueia `metadata` por segurança. Ou seja, o usuário digitava e o dado era descartado em silêncio.

## O que foi implementado

### Backend

1. **CNPJ em cascata** (`services/cnpjService.ts`): BrasilAPI → minhareceita → ReceitaWS → publica.cnpj.ws, com mapeamento de cada schema para `CnpjCompany`. `resolveCompanyByCnpj()` devolve também a fonte que respondeu (procedência). `getCompanyByCnpj()` mantém a assinatura antiga para os demais chamadores.
2. **Serviço de enriquecimento** (`services/lead-enrichment.ts`):
   - CNPJ → razão social/fantasia, CNAE, situação, porte, capital, abertura, sócios, endereço, telefone, e-mail.
   - Google Places (quando a chave tiver permissão) → site, telefone, endereço, nota e nº de avaliações.
   - Busca no Google pelo **browser fleet** quando não há site conhecido → escolhe o site oficial por aderência ao nome (e descarta redes/diretórios) e captura o Instagram dos resultados.
   - Scrape do site (home + página de contato) → título, descrição, logo (og:image/ícone), e-mails, telefones e links de Instagram/Facebook/WhatsApp/YouTube/TikTok.
   - Devolve `sources` (status por fonte: ok/vazio/indisponível/erro), `fields`, `extraFields` e `evidence`. **Não grava nada.**
3. **Rotas** (`routes/leads.ts`):
   - `POST /api/leads/:id/enrich` — mesma regra de acesso de escrita (`resolveLeadWriteAccess`), retorna o resultado para revisão.
   - `PATCH /api/leads/:id/dados-adicionais` — grava os campos livres do metadata preservando chaves internas/estruturadas (`lib/lead-metadata.ts`). Corrige o descarte silencioso.
4. **Regras puras testáveis** (`lib/lead-enrichment-extract.ts`, `lib/lead-metadata.ts`).

### Frontend

- Botão **Buscar dados** no topo do diálogo “Editar cadastro do lead”, com status por fonte e chips de evidência.
- Preenchimento **só de campo vazio** (`lib/crm/lead-enrichment.ts`), listando o que foi preenchido e o que foi mantido; nunca sobrescreve o que o vendedor digitou.
- Campo **Instagram** em “Identidade digital” (antes o handle existia no banco mas não no formulário), salvo no lead.
- “Dados adicionais” agora persistem de verdade; se falharem, o diálogo avisa em vez de fechar como se tivesse salvado tudo.

## Escopo não incluído

- Métricas do Instagram (seguidores/posts): exigem conexão do Instagram do tenant + Business Discovery (cota de 30 contas/semana). O lote identifica o perfil, não as métricas.
- IA para resumir/pontuar o lead (o Prospector já faz isso no fluxo de prospecção).
- Enriquecimento automático em lote/backfill de leads antigos.

## Arquivos alterados

- `artifacts/api-server/src/services/cnpjService.ts`
- `artifacts/api-server/src/services/lead-enrichment.ts` (novo)
- `artifacts/api-server/src/lib/lead-enrichment-extract.ts` (novo) + `.test.ts`
- `artifacts/api-server/src/lib/lead-metadata.ts` (novo) + `.test.ts`
- `artifacts/api-server/src/routes/leads.ts`
- `artifacts/api-server/src/routes/leads.enrichment.contract.test.ts` (novo)
- `artifacts/frontend/src/lib/crm/lead-enrichment.ts` (novo) + `.test.ts`
- `artifacts/frontend/src/pages/LeadDetail.tsx`

## Validação (worktree isolada)

| Check | Comando | Resultado |
|---|---|---|
| Tipos do backend | `tsc -p tsconfig.launch-ci.json --noEmit` | **EXIT 0** |
| Build real do backend | `node ./build.mjs` | **EXIT 0** |
| Testes de extração/merge (API) | `vitest run src/lib/lead-enrichment-extract.test.ts src/lib/lead-metadata.test.ts` | **15/15** |
| Contrato das rotas | `vitest run src/routes/leads.enrichment.contract.test.ts` | **3/3** |
| Build do frontend | `pnpm run build` | **EXIT 0** + bundle dentro do orçamento |
| Testes do frontend | `vitest run src/lib/crm/lead-enrichment.test.ts` | **5/5** |
| UI integrity | `pnpm run audit:ui` | **0 achados** nos trechos novos (gate continua vermelho pelo passivo da base) |
| Tipos do frontend | `pnpm run typecheck` | 0 erro nos trechos novos; erros restantes são pré-existentes em `LeadDetail.tsx` (linhas 1553/1599/1879) |

## Riscos e limitações conhecidas

1. **Busca no Google pelo browser não foi exercitada em produção** neste lote (só o fluxo de compilação/testes). Se o Google devolver consentimento/captcha, a UI mostra “Busca no Google — indisponível” e o restante continua funcionando.
2. **Instagram**: só identificação do perfil. Métricas continuam fora até existir fluxo próprio com a conexão do tenant.
3. Fontes públicas de CNPJ têm limite de requisições; a cascata reduz o risco, e a falha é mostrada ao usuário (nunca preenche dado inventado).
4. Enriquecimento não altera cadastro sozinho: sempre passa pelo “Salvar cadastro”.

## Estado: publicado em produção

- Branch: `feat/crm-enriquecer-lead` (base `origin/main` @ `e43c4b3d5`), commit `8ca0d0922`.
- PR: [#4140](https://github.com/casaforteicf/vendorai-platform-replit/pull/4140) — **mergeado** (squash) em **2026-12-09 13:53:58 UTC**, commit `19facf337`.
- Deploy automático: backend `vendorai-api:main-8555d9f3d` (commit `8555d9f3d`, que contém `19facf337`) com status `OK 20261209-145601`; frontend release `19facf337...` com status `OK 20261209-145401` (symlink `current` aponta para ele).
- Validação do resultado do merge antes do merge: 2026-12-09 14:17 UTC (base `e575b17f6`): `tsc` launch-ci **EXIT 0**, `build.mjs` **EXIT 0**, testes da API **18/18**, `vite build` **EXIT 0**.

### Evidência em produção (pós-deploy, 2026-12-09 14:07 UTC)

| Verificação | Resultado |
|---|---|
| Healthcheck `GET /api/auth/healthz` | **200** |
| Bundle da API contém `leads/:id/enrich` | **1 ocorrência** |
| Bundle da API contém `dados-adicionais` | **1 ocorrência** |
| `POST /api/leads/x/enrich` sem token | **401** `Missing or invalid authorization header` (rota registrada; 404 significaria ausente) |
| `PATCH /api/leads/x/dados-adicionais` sem token | **401** idem |
| Release do frontend contém “Buscar dados do lead” | `LeadDetail-local-DXKfErVM.js` no release `19facf337...` |

### Como testar

1. Abrir um lead → **Editar cadastro do lead** → **Buscar dados** (no topo).
2. No lead da Vianatur (sem CNPJ/site): a busca tenta Google/Instagram pelo nome; com CNPJ, traz Receita + site + redes.
3. Conferir “Fontes consultadas” e as evidências; os campos vazios são preenchidos e o que já estava digitado é mantido.
4. **Salvar cadastro** grava inclusive os “Dados adicionais”.

- Sem migração de banco (metadata já existe; nenhuma coluna nova).
- Rollback: reverter o commit `19facf337` ou voltar o symlink/`DEPLOY_IMAGE` para a imagem anterior (`vendorai-api:main-e575b17f6`).

Atualizado em: 2026-12-08.
