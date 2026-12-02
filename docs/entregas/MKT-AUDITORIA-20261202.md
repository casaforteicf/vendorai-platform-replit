# MKT-AUDITORIA-20261202 — Melhorias da auditoria de Marketing (CasaForteICF)

- **Lote:** MKT-AUDITORIA-20261202
- **Versão:** v1 (2026-12-02)
- **Origem:** `Auditoria_Completa_Marketing_VendorAI_CasaForteICF_2026-12-02.pdf` (10 páginas, somente leitura)
- **Autorização:** o dono autorizou seguir o planejamento da auditoria (seções F e I) em 02/12/2026
- **Branch:** `feat/mkt-auditoria-20261202` (rebaseada sobre `main` @ `3b5e6a4af`)
- **Estado:** **implementado e validado tecnicamente** (build de container com gate tsc + esbuild, homologação Contabo). **Não publicado**: falta aprovação de merge.

---

## 1. Objetivo

Executar o plano priorizado da auditoria sem inventar capacidade: primeiro tornar a operação
**verificável** (P0 de infraestrutura/dados), depois **tornar a tela honesta e a capacidade
real** (P1 de observabilidade e fluxo de produção).

Fora de escopo por decisão explícita: **ligar autonomia do Vendi/Browser Agent**, contratar
serviço pago, criar conexões sociais/WhatsApp/Ads reais e publicar conteúdo de verdade.

## 2. P0 — infraestrutura e dados (executado e evidenciado)

### 2.1 `MASTER_ENCRYPTION_KEY` ausente (MKT-011, P0)

**Diagnóstico:** `artifacts/api-server/src/lib/crypto.ts:6` lança `MASTER_ENCRYPTION_KEY not
configured`; a variável **não existia em nenhum container**. Consequência: Browser Agent falha
com HTTP 500 antes de navegar (exatamente o achado da auditoria), BYOK e credenciais de
integração não podem ser lidas/gravadas.

**Evidência de que a chave estava perdida, não inexistente:** 7 conexões do Browser Agent têm
`cookies_encrypted` gravados; não haveria como gravá-los sem a chave.

**Correção:**
1. Chave original recuperada do dump `prod-before-key-update.json` (64 caracteres) e gravada em `/root/vendorai-key-backup/master.key` (modo 600).
2. `/opt/vendorai/deploy-backend.sh` passou a injetar `MASTER_ENCRYPTION_KEY` no envfile do rebuild (mesmo padrão da chave OpenAI), para **não se perder no próximo deploy**.
3. Redeploy com a mesma imagem → homologação + produção com a chave.

**Prova de que é a chave correta (não apenas uma chave nova):** decriptei um `cookies_encrypted`
real de produção com `scrypt(key,"vendorai-salt",32)` + AES-256-GCM → **JSON válido com 9 itens**
(sem imprimir conteúdo). Uma chave nova produziria falha de autenticação GCM.

> Autonomia do Vendi (`vendiAutonomyEnabled`) permanece **desligada**. O P0 pedia corrigir a
> chave, não habilitar autonomia.

### 2.2 Identidade do banco (MKT-015/backlog P0-3)

**Resposta definitiva:** a API **não usa Supabase**. O container aponta para
`postgresql://vendorai_app_login:***@vendorai-prod-db:5432/vendorai_migration_prepare` — Postgres
na própria Contabo. A "ausência de `marketing_autonomy_policy`" no Supabase era **artefato de
observar outro banco**: a coluna **existe** no banco real
(`content_autopilot_config.marketing_autonomy_policy`).

**Impacto:** qualquer conclusão de auditoria baseada em contagens do Supabase `vendorai-core`
não descreve o runtime. Vale para as duas auditorias desta semana.

### 2.3 DNS e origem do frontend (MKT-015/backlog P0-2)

| Verificação | Resultado |
|---|---|
| `getent hosts app.appvendorai.com` | `31.220.96.205` (Contabo) |
| nginx | `server_name app.appvendorai.com; root /var/www/vendorai-app/current` |
| symlink `current` | `releases/3b5e6a4af1d5cc4ae017038864fa301b14af31e5` |
| sha256 do `index.html` local **vs** servido via HTTPS | `228c97c08717f5de` **=** `228c97c08717f5de` |

O Cloudflare Pages (`vendorai`) **não serve** este domínio. O frontend publicado é o da Contabo,
e o que o usuário vê é exatamente o release do commit em `main`.

## 3. P1 — código implementado neste lote

### 3.1 `GET /api/tenants/:tenantId/marketing/capabilities` (P0-4 / P1-4 / P1-8 do backlog)

Arquivo novo: `artifacts/api-server/src/routes/marketing_capabilities.ts`, registrado em
`src/routes/index.ts`. Read-only, tenant-scoped (`requireSameTenanOrSuperAdmin`), **sem expor
token/URL/prompt**:

- `text`, `image` — credencial de IA (BYOK ativo **ou** chave de plataforma) + modelo efetivo;
- `video` — Vertex/Veo (`VENDORAI_VERTEX_VIDEO_GCS_URI` + credencial) ou `REPLICATE_API_TOKEN`;
- `landingPage`, `ads` (contas Meta/Google ativas), `social`, `publication`, `whatsapp`, `email` (canais);
- `browserAgent` — runtime + criptografia.

Cada item devolve `{ available, status, reason, detail }`. `available:false` **sempre** traz
motivo em português pronto para a UI. Tenant inexistente → **404** (nunca "tudo zero").

### 3.2 ContentHub: falha de fonte não é zero (MKT-006/017)

Antes: `fetch(...).then(r => r.ok ? r.json() : [])` — 5xx/403 viravam lista vazia e a jornada
dizia "0 produzidas". Agora cada fonte (calendário, publicações, insights) tem estado próprio;
a visão mostra **"Indisponível agora"** e um aviso consolidado quando alguma fonte falhou, e a
narrativa da etapa 4 não afirma números que não conseguiu ler.

### 3.3 Botão de produtor por tipo consulta capacidade real (MKT-001)

`ContentProductionQueue` passou a carregar `/marketing/capabilities` junto do `load()` (mesmo
ciclo de polling de 12 s). O botão do item deixa de ser `available: true` por tipo e passa a
respeitar a conexão/provedor do tenant, com o motivo no `title`. Sem leitura de capability
(rede falhou), mantém o comportamento anterior em vez de travar a produção.

### 3.4 Status da campanha derivado dos contadores (MKT-018)

Antes: `ready > 0 → "Preparando"` (30 "a preparar" e 0 em produção apareciam como trabalho em
andamento). Agora: `Rascunho` → `Planejada` → `Aprovada · pronta para produzir` → `Em produção`
→ `Em publicação` → `Publicada`, sempre coerente com os contadores exibidos.

## 4. Validação (real, executada)

| Gate | Comando | Resultado |
|---|---|---|
| Build do bundle (gate real) | `node build.mjs` em `artifacts/api-server` | **EXIT 0** |
| Gate do pipeline de deploy (tsc + esbuild consistentes) | `docker build -f /opt/vendorai/Dockerfile.deploy` | **EXIT 0** (imagem `vendorai-api:mkt-audit-1930`) |
| Frontend | `vite build --config vite.config.ts` | **EXIT 0** (1m 07s) |
| Homologação Contabo | `DEPLOY_IMAGE=... HOMOLOG_ONLY=1 deploy-backend.sh` | healthcheck **200**, produção intocada |
| `GET /marketing/capabilities` em homolog | token `homolog-login` | **HTTP 200** com 10 capacidades honestas |
| Mesma rota sem token | — | **HTTP 401** |
| Mesma rota para tenant inexistente | — | **HTTP 404** (após guarda-corpo) |

> **Limitação registrada:** o `tsc -p tsconfig.launch-ci.json` rodado **no worktree** acusa ~659
> erros pré-existentes de resolução duplicada de `drizzle-orm` (ambiente, não código). Por isso o
> gate de tipos foi exercido **dentro da imagem de deploy**, com `pnpm install` limpo — onde passou.
> Nenhum erro aponta para os arquivos deste lote.

## 5. Itens da auditoria que NÃO foram feitos (e por quê)

| Item | Motivo | Próximo passo |
|---|---|---|
| Conectar redes/WhatsApp/Ads/e-mail (P1-3) | Exige OAuth e credenciais do dono; nenhuma conexão existe hoje. O lote entrega o **bloqueio explícito** com motivo. | Dono conecta os canais em Configurações; a capability passa a `ready` sozinha |
| Publicar/agendar de verdade (P1-2) | Sem conexão e sem autorização de publicação | Após conexão + opt-in |
| Deduplicar publicação calendário ↔ `social_publications` (P2-1) | Não há chave canônica ligando as duas fontes no schema; deduplicar por heurística criaria número errado | Definir `publication_id` canônico em migration |
| Reconciliação dos 43 assets sem `project_id` (P1-7) | A auditoria manda **não inventar** vínculo quando a origem não é determinável | Relatório read-only + vínculo só com origem comprovada |
| Autonomia do Vendi (P0-1 parte 2) | Fora de escopo: exige decisão de risco do dono | Revalidar missão read-only e decidir |
| Bridges L6 / polling DOM (P2-2) | Refatoração ampla, sem paridade de dados provada | Lote próprio |
| CRM UTM→lead→deal→relatório (P1-9) | Precisa de fixture isolada e ciclo de captura | Lote próprio |

## 6. Impacto e dependências

- **Backend:** rota nova (aditiva). Nenhuma rota ou contrato existente alterado.
- **Frontend:** três arquivos (`ContentHub`, `ContentCampanhasHub`, `ContentProductionQueue`),
  mudanças de estado e rótulo; nenhuma remoção de ação.
- **Infra:** `deploy-backend.sh` passa a injetar `MASTER_ENCRYPTION_KEY`; se o arquivo
  `/root/vendorai-key-backup/master.key` desaparecer, o rebuild **não** falha (apenas mantém o env
  atual), então o arquivo deve entrar no backup da VPS.
- **Sem** migration, sem alteração de dados, sem serviço pago novo.

## 7. Situação

- Implementado: P0 infra (chave + banco + roteamento) e P1 de observabilidade/capacidade.
- Validado tecnicamente: sim (build de container + homologação).
- Homologado: sim (homologação Contabo; homolog devolvida à imagem de `main` após o teste).
- Aprovado / publicado: **não** — aguarda merge do PR.
- Produção: **intocada por este lote** (o deploy de 02/12 no início da sessão foi apenas a
  restauração da `MASTER_ENCRYPTION_KEY`, com a mesma imagem `main-956702b6d`).

## 8. Atualização

2026-12-02 — criação do lote, evidências de P0 e implementação/validação do P1.
