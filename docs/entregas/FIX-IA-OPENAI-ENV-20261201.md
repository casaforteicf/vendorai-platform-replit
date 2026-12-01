# FIX-IA-OPENAI-ENV-20261201 — IA indisponível por envfile corrompido no deploy

- **Lote:** FIX-IA-OPENAI-ENV-20261201
- **Versão:** v1 (2026-12-01)
- **Natureza:** incidente de infraestrutura (deploy), **sem alteração de código de aplicação**
- **Estado:** **validado tecnicamente e aplicado em produção** (correção de infra concluída); registro no Git pendente de merge

## 1. Sintoma

No CRM → Lead (`/crm/leads/:id`), ao abrir o lead, aparecia o toast vermelho:

> **Serviço de IA indisponível** — "A OpenAI está com instabilidade. Tente novamente em instantes."

O painel "Inteligência do Cliente" permanecia em "Aguardando dados suficientes para recomendar uma ação".
A mensagem sugeria indisponibilidade do provedor — **o que não era o caso**.

## 2. Causa raiz (confirmada)

O container de produção **não tinha a variável `OPENAI_API_KEY`**. A chave da OpenAI estava
**concatenada na linha do `REPLICATE_API_TOKEN`**, anulando as duas credenciais:

```
REPLICATE_API_TOKEN=r8_UCewDP...<OPENAI_API_KEY colada aqui>
```

Sequência que produziu isso:

1. `/root/vendorai-key-backup/replicate.key` foi reescrito em **2026-12-01 16:59 (CET)** **sem o `\n` final** (40 bytes, terminava no último caractere).
2. `/opt/vendorai/deploy-backend.sh`, função `rebuild_container`, montava o envfile assim:
   ```bash
   sed s/^/REPLICATE_API_TOKEN=/ /root/vendorai-key-backup/replicate.key >> $ENVFILE   # sem \n
   printf 'OPENAI_API_KEY=%s\n' "$(cat "$OPENAI_KEY_FILE")" >> "$ENVFILE"              # grudava na linha anterior
   ```
3. O deploy automático das **18:56 (CET)** (commit `570c8c9d48459adfd7649910d30c5c5084bfdb7f`, imagem `vendorai-api:main-570c8c9d4`) recriou **homolog e prod** com esse envfile.
4. A partir daí, toda chamada de IA falhava em `resolveAIKey` com `OPENAI_API_KEY environment variable is not set`.

Reprodução determinística do defeito: o envfile gerado pelo script tinha **0 linhas** iniciando com
`OPENAI_API_KEY=`; com um `\n` no fim do `replicate.key`, passa a ter **1 linha** correta (e o
`REPLICATE_API_TOKEN` volta a ter 40 caracteres, sem sufixo colado).

### Evidências

Log de produção (`docker logs vendorai-prod-api-final`):

```
"message":"OPENAI_API_KEY environment variable is not set"
  at resolveAIKey (artifacts/api-server/src/lib/ai-gateway.ts:91)
  at callOpenAI (artifacts/api-server/src/lib/ai-gateway.ts:381)
  at analyzeLeadIntelligence (artifacts/api-server/src/lib/analyze-intelligence.ts:452)
  at artifacts/api-server/src/routes/customer_intelligence.ts:610
```

`docker inspect vendorai-prod-api-final` (valores mascarados): uma única entrada
`REPLICATE_API_TOKEN=...=sk-proj-...` — sem entrada `OPENAI_API_KEY`.

Banco (`ai_usage_logs`, prod): última chamada de IA **bem-sucedida** às `2026-12-01 14:00 UTC`
(15:00 CET); **nenhuma** chamada com sucesso depois do deploy. Nenhum registro de falha foi gravado,
porque o erro ocorre **antes** do `try/catch` que chama `logUsage`.

Chave em si: `GET https://api.openai.com/v1/models` com a chave de `/root/vendorai-key-backup/openai-new.key` → **HTTP 200**.

## 3. Por que a tela mentiu (3 camadas de mascaramento)

| # | Camada | Efeito |
|---|---|---|
| 1 | `resolveAIKey` lança antes do `try` de `callOpenAI` | falha **não** entra em `ai_usage_logs` → painel "Consumo de IA" fica vazio |
| 2 | `customer_intelligence.ts` converte **qualquer** erro em `502` | erro de configuração/cota vira "serviço indisponível" |
| 3 | `LeadDetail.tsx` fixa o texto "A OpenAI está com instabilidade" | atribui ao provedor um erro nosso |

## 4. Correção aplicada (infra, direto na Contabo)

1. `/root/vendorai-key-backup/replicate.key`: backup em `replicate.key.bak-20261201` e **newline final** acrescentado (41 bytes).
2. `/opt/vendorai/deploy-backend.sh` blindado: `printf ... \n` em vez de `sed >>`, com `tr -d '\r\n'` (protege também contra CRLF), e **guarda-corpo** que aborta o rebuild se o envfile sair sem `OPENAI_API_KEY`:

```bash
   if [ -f /root/vendorai-key-backup/replicate.key ]; then
     sed -i /^REPLICATE_API_TOKEN=/d $ENVFILE
     printf 'REPLICATE_API_TOKEN=%s\n' "$(tr -d '\r\n' < /root/vendorai-key-backup/replicate.key)" >> "$ENVFILE"
   fi
   ...
   if [ -f "$OPENAI_KEY_FILE" ]; then
     sed -i '/^OPENAI_API_KEY=/d' "$ENVFILE"
     printf 'OPENAI_API_KEY=%s\n' "$(tr -d '\r\n' < "$OPENAI_KEY_FILE")" >> "$ENVFILE"
     if ! grep -q '^OPENAI_API_KEY=' "$ENVFILE"; then
       log "ERRO: envfile gerado sem OPENAI_API_KEY - abortando rebuild de $OLD"
       rm -f "$ENVFILE"
       return 1
     fi
   fi
```

3. Redeploy **com a mesma imagem** (sem git/build), para trocar só o env:

```
DEPLOY_IMAGE=vendorai-api:main-570c8c9d4 FORCE=1 bash /opt/vendorai/deploy-backend.sh
```

## 5. Validação (real, executada)

| Verificação | Resultado |
|---|---|
| `bash -n deploy-backend.sh` | OK |
| Simulação do envfile com a nova lógica | 1 × `OPENAI_API_KEY=`, 1 × `REPLICATE_API_TOKEN=r8_` |
| Redeploy `DEPLOY_IMAGE` (23:27 → 23:28 CET) | HOMOLOG healthcheck OK (200); PROD healthcheck OK (200); sem rollback |
| `printenv OPENAI_API_KEY` no container novo | presente, 164 caracteres |
| `printenv REPLICATE_API_TOKEN` no container novo | 40 caracteres (sem sufixo) |
| `GET https://api.openai.com/v1/chat/completions` de dentro do container (`gpt-4o-mini`) | **HTTP 200**, resposta `"Ok."` |
| `GET /api/auth/healthz` prod | 200 |
| Erros `OPENAI_API_KEY ... not set` após o restart | 0 |
| Containers `-prev` de rollback | removidos após sucesso (rollback chain íntegra) |

`/opt/vendorai/deploy-state/last-status`:
```
OK 20261201-222721 imagem=vendorai-api:main-570c8c9d4 commit=vendorai-api:main-570c8c9d4
```

Nada foi feito em código de app, banco, storage ou frontend. Produção segue **imutável em código** — só o env foi recomposto.

### 5.1 Prova end-to-end do caminho de IA (homologação, mesma imagem)

Para não depender da boa vontade do acaso, o caminho real foi exercitado em **homologação**
(mesma imagem `main-570c8c9d4`, mesmo código):

1. `POST /api/auth/homolog-login` → token de homologação (`VENDORAI_HOMOLOGATION_SEED=1`).
2. Lead de teste criado por SQL em `vendorai-homolog-db` (a rota `POST /api/leads` está quebrada em homolog — ver §7.2).
3. `POST /api/tenants/homolog-krafht/leads/<id>/intelligence/analyze` → **HTTP 200** com análise completa
   (`intentAnalysis`, `journeyStage: "pré-venda"`, `churnRisk: 0`, `nextBestAction`, `outreachPlan`).

Antes disso, a primeira tentativa em homolog deu **502** com uma causa **diferente** e reveladora:
`Unknown usage metric: ai_assist` (`commercial-usage.ts:390`) — a tabela `usage_metrics` do homolog estava
**vazia (0 linhas)**. Ou seja: **qualquer** linha ausente em `usage_metrics` também derruba toda a IA com
o mesmo 502 "OpenAI com instabilidade". O homolog foi sembrado com as 25 métricas existentes em produção
(`insert ... on conflict (key) do nothing`) e o caminho passou a responder 200. Dados de teste removidos
(lead, `customer_intelligence`, `intelligence_analysis_log`, `ai_usage_logs`).

## 6. Pendências (próximo lote, com autorização)

1. **Mensagem honesta na UI**: distinguir "IA não configurada", "cota/créditos esgotados", "limite por hora" e "indisponibilidade real do provedor" — hoje tudo é 502 + "OpenAI com instabilidade" (`artifacts/frontend/src/pages/LeadDetail.tsx:1172-1177`).
2. **Logar falha antes da chamada**: `resolveAIKey`/`checkQuota` fora do `try` de `callOpenAI` deixam a falha invisível em `ai_usage_logs` e no painel de consumo.
3. **Fail-fast no boot**: a API deve recusar subir (ou logar `fatal`) sem `OPENAI_API_KEY`/`REPLICATE_API_TOKEN` válidos, em vez de degradar silenciosamente todos os recursos de IA.
4. **Publicar `deploy-backend.sh` no repositório**: o script vive só na VPS; sem cópia versionada, esse patch não tem rastreabilidade de código.
5. **Homologação com deriva de schema** (encontrado nesta sessão, **não corrigido**):
   - `tenant_user_functions.last_assigned_at` não existe no banco de homolog → `POST /api/leads` responde **500** (`round-robin.ts:184`). Produção **tem** a coluna (verificado), então é deriva só do homolog.
   - `usage_metrics` estava vazia em homolog → toda IA respondia 502. **Semeada** com as 25 métricas de produção nesta sessão (dado de homolog, sem impacto em produção).

## 7. Referências

- `artifacts/api-server/src/lib/ai-gateway.ts:91` (`resolveAIKey`), `:381` (chamada)
- `artifacts/api-server/src/lib/analyze-intelligence.ts:452-473`
- `artifacts/api-server/src/routes/customer_intelligence.ts:609-634`
- `artifacts/frontend/src/pages/LeadDetail.tsx:1149-1191`
- `docs/entregas/ALINHA-01-IMAGE-QUALITY.md` (incidente anterior de chave OpenAI, causa diferente: sem créditos)
