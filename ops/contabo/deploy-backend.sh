#!/usr/bin/env bash
# =============================================================================
# deploy-backend.sh  -  Auto-deploy do backend Vendor.ai na Contabo
# -----------------------------------------------------------------------------
# Fluxo (tudo automatico, com portoes):
#   fetch main -> (se commit novo) gate tsc --noEmit -> build 1 imagem ->
#   HOMOLOG (:5000) -> healthcheck -> PROD (:5001) -> healthcheck ->
#   rollback automatico se a prod nao subir.
#
# Sem GitHub Actions. Roda na propria VPS (via cron) ou manualmente.
# Custo zero (usa a Contabo que ja existe).
#
# Modos:
#   DRY_RUN=1 bash deploy-backend.sh   -> so mostra o que faria, NAO altera nada
#   bash deploy-backend.sh             -> deploy real
# =============================================================================
set -uo pipefail

# Docker 29 + containerd: o builder legado pode travar na exportação de camadas
# (lease/snapshot inconsistente). BuildKit/buildx já é o caminho suportado e
# foi validado no deploy do ALINHA-01 (2026-11-26).
export DOCKER_BUILDKIT=1

### ---- Config -------------------------------------------------------------
BRANCH="main"
BASE="/opt/vendorai"
SRC_DIR="$BASE/deploy-src"
STATE_DIR="$BASE/deploy-state"
LOG_DIR="$BASE/logs"
DOCKERFILE="$BASE/Dockerfile.deploy"
HOMOLOG_CONTAINER="${HOMOLOG_CONTAINER:-vendorai-homolog-api}"
PROD_CONTAINER="${PROD_CONTAINER:-vendorai-prod-api-final}"
HEALTH_PATH="/api/auth/healthz"
IMAGE_REPO="vendorai-api"
HEALTH_RETRIES=40          # 40 x 3s = ate 2 min para o container ficar saudavel
HEALTH_SLEEP=3
DRY_RUN="${DRY_RUN:-0}"
LOCK="$BASE/deploy.lock"
# Clones existentes de onde descobrir o remote autenticado (token/deploy key ja configurado):
CRED_REFS="$BASE/app $BASE/prod-main $BASE/r2-build $BASE/validation-main"

mkdir -p "$STATE_DIR" "$LOG_DIR"
TS="$(date +%Y%m%d-%H%M%S)"
LOG="$LOG_DIR/deploy-$TS.log"
# tudo que sair daqui vai pra tela E pro log
exec > >(tee -a "$LOG") 2>&1

log(){ echo "[$(date +%H:%M:%S)] $*"; }
fail(){ log "ERRO: $*"; echo "FAIL $TS :: $*" > "$STATE_DIR/last-status"; exit 1; }

### ---- Lock: evita dois deploys ao mesmo tempo (cron) ---------------------
if [ -f "/opt/vendorai/deploy-state/manual-homolog.lock" ] && [ "${HOMOLOG_ONLY:-0}" != "1" ]; then
  echo "Homologação manual protegida; deploy automático suspenso."
  exit 0
fi

exec 9>"$LOCK"
if ! flock -n 9; then
  log "Outro deploy em andamento. Saindo."
  exit 0
fi

### ---- 1. Garantir o clone de build (deploy-src) --------------------------
ensure_src(){
  if [ -d "$SRC_DIR/.git" ]; then return 0; fi
  log "deploy-src nao existe; procurando remote autenticado em clones existentes..."
  local url="" d
  for d in $CRED_REFS; do
    url="$(git -C "$d" remote get-url origin 2>/dev/null || true)"
    if [ -n "$url" ]; then log "Usando origin descoberto em $d"; break; fi
  done
  [ -z "$url" ] && fail "nao achei nenhum clone existente com 'origin' pra reaproveitar as credenciais"
  log "Clonando (shallow) a main em $SRC_DIR ..."
  git clone --depth 1 --single-branch --branch "$BRANCH" "$url" "$SRC_DIR" \
    || fail "git clone falhou (credenciais do GitHub na VPS?)"
}
if [ -n "${DEPLOY_IMAGE:-}" ]; then
  # Modo "deploy de imagem existente" (ex: rollback para vendorai-api:r2).
  # Pula git + build; so faz a troca segura (homolog -> prod) com healthcheck.
  NEW_IMAGE="$DEPLOY_IMAGE"
  docker image inspect "$NEW_IMAGE" >/dev/null 2>&1 || fail "imagem $NEW_IMAGE nao existe na VPS"
  log "Modo DEPLOY_IMAGE: usando imagem existente $NEW_IMAGE (sem git/build)"
else
ensure_src

### ---- 2. Fetch e deteccao de commit novo ---------------------------------
cd "$SRC_DIR" || fail "nao entrei em $SRC_DIR"
git fetch --depth 1 origin "$BRANCH" --quiet || fail "git fetch falhou"
REMOTE_SHA="$(git rev-parse "origin/$BRANCH")"
LAST_DEPLOYED="$(cat "$STATE_DIR/last-deployed-sha" 2>/dev/null || echo none)"

if [ "$DRY_RUN" != "1" ] && [ "${FORCE:-0}" != "1" ] && [ "${REMOTE_SHA:-DEPLOY_IMAGE}" = "$LAST_DEPLOYED" ]; then
  log "Nada novo (main $REMOTE_SHA ja publicado). Saindo. (use FORCE=1 pra republicar)"
  exit 0
fi
log "Alvo: main @ $REMOTE_SHA  (ultimo publicado: $LAST_DEPLOYED)  dry_run=$DRY_RUN"
git reset --hard "origin/$BRANCH" --quiet || fail "git reset falhou"
SHA_SHORT="$(git rev-parse --short HEAD)"
NEW_IMAGE="$IMAGE_REPO:main-$SHA_SHORT"

[ -f "$DOCKERFILE" ] || fail "Dockerfile.deploy nao encontrado em $DOCKERFILE (rode o bootstrap)"

### ---- 3. Build (o gate tsc --noEmit esta DENTRO do Dockerfile) -----------
# Se o tsc falhar, o 'docker build' falha e NADA vai para homolog/prod.
### ---- 3.0 Gate CRM: contrato de movimentacao + testes + guardas --------
# Falhou = nada vai para homolog nem prod (producao intacta).
if [ -d "$SRC_DIR/node_modules" ] && [ -f "$SRC_DIR/infra/deploy/gate.sh" ] && [ "$DRY_RUN" != "1" ]; then
  log "Gate CRM (contrato + testes + guardas)..."
  GATE_MODE=api bash "$SRC_DIR/infra/deploy/gate.sh" \
    || fail "gate CRM FALHOU -> nada foi para homolog nem prod (producao intacta)"
fi

log "Build da imagem $NEW_IMAGE (inclui gate tsc --noEmit)..."
if [ "$DRY_RUN" = "1" ]; then
  log "[DRY-RUN] pularia: docker build -f $DOCKERFILE -t $NEW_IMAGE $SRC_DIR"
else
  docker build -f "$DOCKERFILE" -t "$NEW_IMAGE" "$SRC_DIR" \
    || fail "build/tsc FALHOU -> nada foi para homolog nem prod (producao intacta)"
fi
fi

### ---- Helpers de container ------------------------------------------------
get_hostport(){ # primeira hostPort publicada do container
  docker inspect -f '{{range $p,$c := .HostConfig.PortBindings}}{{range $c}}{{.HostPort}} {{end}}{{end}}' "$1" 2>/dev/null | awk '{print $1}'
}

healthcheck(){ # $1 = hostport
  local hostport="$1" url i code
  url="http://127.0.0.1:${hostport}${HEALTH_PATH}"
  for i in $(seq 1 "$HEALTH_RETRIES"); do
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$url" 2>/dev/null || echo 000)"
    if [ "$code" = "200" ]; then log "healthcheck OK  $url  [$code]  (tentativa $i)"; return 0; fi
    sleep "$HEALTH_SLEEP"
  done
  log "healthcheck FALHOU  $url  ultimo_code=$code"
  return 1
}

# Recria o container preservando a receita (rede, aliases, portas, volumes, env),
# trocando apenas a imagem. Preserva o antigo (renomeado) para rollback.
rebuild_container(){
  local OLD="$1" NEW_IMG="$2"
  if ! docker inspect "$OLD" >/dev/null 2>&1; then
    log "Container $OLD nao existe."
    return 1
  fi
  local PREV="${OLD}-prev-$TS"
  local ENVFILE; ENVFILE="$(mktemp "$BASE/.env.XXXXXX")"; chmod 600 "$ENVFILE"

  # env (valores ficam so no arquivo, nunca sao impressos). Remove ruido do base image.
  docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$OLD" \
    | grep -vE '^(HOSTNAME|HOME)=' > "$ENVFILE"
  if [ -f /root/vendorai-key-backup/replicate.key ]; then
    sed -i /^REPLICATE_API_TOKEN=/d $ENVFILE
    # printf (e nao 'sed >>') garante o \n final. Sem ele a proxima variavel
    # (OPENAI_API_KEY) era concatenada nesta linha e o container subia SEM a
    # chave da OpenAI -> todo AI respondia 502 "OpenAI com instabilidade".
    printf 'REPLICATE_API_TOKEN=%s\n' "$(tr -d '\r\n' < /root/vendorai-key-backup/replicate.key)" >> "$ENVFILE"
  fi
  if [ "$OLD" = "vendorai-homolog-api" ] || [ "$OLD" = "vendorai-homolog-api-vendi3610" ]; then
    if [ -n "${HOMOLOG_DROP_ENV:-}" ]; then sed -i "/^${HOMOLOG_DROP_ENV}=/d" "$ENVFILE"; fi
    if [ -n "${HOMOLOG_EXTRA_ENV:-}" ]; then printf '%s\n' "$HOMOLOG_EXTRA_ENV" >> "$ENVFILE"; fi
  fi

  # Atualiza a credencial OpenAI sem imprimir seu valor.
  local OPENAI_KEY_FILE="/root/vendorai-key-backup/openai-new.key"
  if [ -f "$OPENAI_KEY_FILE" ]; then
    sed -i '/^OPENAI_API_KEY=/d' "$ENVFILE"
    printf 'OPENAI_API_KEY=%s\n' "$(tr -d '\r\n' < "$OPENAI_KEY_FILE")" >> "$ENVFILE"
    # Guarda-corpo: nunca mais subir container sem a credencial de IA.
    if ! grep -q '^OPENAI_API_KEY=' "$ENVFILE"; then
      log "ERRO: envfile gerado sem OPENAI_API_KEY - abortando rebuild de $OLD"
      rm -f "$ENVFILE"
      return 1
    fi
  fi

  # Chave mestra de criptografia (BYOK, conexoes do Browser Agent, integracoes).
  # Sem ela, encrypt/decrypt lancam "MASTER_ENCRYPTION_KEY not configured" e o
  # Browser Agent responde 500 antes de navegar (MKT-011 da auditoria 02/12).
  local MASTER_KEY_FILE="/root/vendorai-key-backup/master.key"
  if [ -f "$MASTER_KEY_FILE" ]; then
    sed -i '/^MASTER_ENCRYPTION_KEY=/d' "$ENVFILE"
    printf 'MASTER_ENCRYPTION_KEY=%s\n' "$(tr -d '\r\n' < "$MASTER_KEY_FILE")" >> "$ENVFILE"
  fi

  local RP_NAME RP_MAX PORTS MOUNTS NETLINE
  RP_NAME="$(docker inspect -f '{{.HostConfig.RestartPolicy.Name}}' "$OLD")"; [ -z "$RP_NAME" ] && RP_NAME="unless-stopped"
  RP_MAX="$(docker inspect -f '{{.HostConfig.RestartPolicy.MaximumRetryCount}}' "$OLD")"
  PORTS="$(docker inspect -f '{{range $p,$c := .HostConfig.PortBindings}}{{range $c}}{{.HostIp}}:{{.HostPort}}:{{$p}} {{end}}{{end}}' "$OLD")"
  MOUNTS="$(docker inspect -f '{{range .Mounts}}{{if eq .Type "bind"}}{{.Source}}:{{.Destination}}{{if not .RW}}:ro{{end}} {{else if eq .Type "volume"}}{{.Name}}:{{.Destination}}{{if not .RW}}:ro{{end}} {{end}}{{end}}' "$OLD")"
  NETLINE="$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}~{{range $v.Aliases}}{{.}},{{end}}|{{end}}' "$OLD")"

  # monta os argumentos
  local ARGS=( --name "$OLD" )
  if [ "$RP_NAME" = "on-failure" ] && [ -n "$RP_MAX" ] && [ "$RP_MAX" != "0" ]; then
    ARGS+=( --restart "on-failure:$RP_MAX" )
  else
    ARGS+=( --restart "$RP_NAME" )
  fi
  ARGS+=( --env-file "$ENVFILE" )
  # Revisão exposta no /api/auth/healthz e no diagnóstico; retenção de rascunhos
  # (ARQ-014) ligada com TTL conservador de 180 dias.
  ARGS+=( -e "GIT_COMMIT_SHA=${SHA_SHORT:-unknown}" )
  ARGS+=( -e "ARQDOR_DRAFT_ARCHIVE_ENABLED=true" )
  ARGS+=( -e "ARQDOR_DRAFT_TTL_DAYS=180" )
  ARGS+=( -e "ARQDOR_PROJECT_ACL_ENABLED=true" )
  local p; for p in $PORTS;  do ARGS+=( -p "$p" ); done
  local m; for m in $MOUNTS; do ARGS+=( -v "$m" ); done

  # rede primaria (+aliases); extras sao conectadas depois
  local first="${NETLINE%%|*}"
  local PRIMARY_NET="${first%%~*}"
  local al="${first#*~}"
  ARGS+=( --network "$PRIMARY_NET" )
  local a; IFS=',' read -ra ALS <<< "$al"
  for a in ${ALS[@]+"${ALS[@]}"}; do [ -n "$a" ] && ARGS+=( --network-alias "$a" ); done

  if [ "$DRY_RUN" = "1" ]; then
    log "[DRY-RUN] Receita de '$OLD' -> imagem $NEW_IMG:"
    log "          restart=$RP_NAME"
    log "          portas = [$PORTS]"
    log "          volumes= [$MOUNTS]"
    log "          rede primaria = $PRIMARY_NET  aliases=[$al]"
    log "          env = $(wc -l < "$ENVFILE") variaveis (valores ocultos)"
    local extras; extras="$(echo "$NETLINE" | tr '|' '\n' | tail -n +2 | cut -d'~' -f1 | tr '\n' ' ')"
    log "          redes extras = [$extras]"
    rm -f "$ENVFILE"
    return 0
  fi

  # --- SWAP real: para+renomeia o antigo (libera a porta), cria+sobe o novo ---
  log "Preservando container antigo como $PREV e subindo o novo..."
  docker stop "$OLD" >/dev/null 2>&1 || true
  docker rename "$OLD" "$PREV" || { rm -f "$ENVFILE"; log "rename de $OLD falhou"; return 1; }

  if ! docker create "${ARGS[@]}" "$NEW_IMG" >/dev/null; then
    log "docker create falhou -> revertendo"
    docker rename "$PREV" "$OLD" && docker start "$OLD" >/dev/null 2>&1 || true
    rm -f "$ENVFILE"; return 1
  fi
  # redes extras
  echo "$NETLINE" | tr '|' '\n' | tail -n +2 | while IFS='~' read -r xnet _; do
    [ -n "$xnet" ] && docker network connect "$xnet" "$OLD" >/dev/null 2>&1 || true
  done
  if ! docker start "$OLD" >/dev/null; then
    log "docker start falhou -> revertendo"
    docker rm -f "$OLD" >/dev/null 2>&1 || true
    docker rename "$PREV" "$OLD" && docker start "$OLD" >/dev/null 2>&1 || true
    rm -f "$ENVFILE"; return 1
  fi
  rm -f "$ENVFILE"
  echo "$PREV" > "$STATE_DIR/prev-$OLD"
  log "Novo container '$OLD' no ar (antigo guardado como $PREV)."
  return 0
}

rollback(){ # $1 = nome do container; restaura o -prev preservado
  local OLD="$1" PREV
  PREV="$(cat "$STATE_DIR/prev-$OLD" 2>/dev/null || true)"
  [ -z "$PREV" ] && { log "sem container -prev pra rollback de $OLD"; return 1; }
  log "ROLLBACK $OLD: removendo o novo e restaurando $PREV ..."
  docker rm -f "$OLD" >/dev/null 2>&1 || true
  docker rename "$PREV" "$OLD" || return 1
  docker start "$OLD" >/dev/null 2>&1 || true
}

cleanup_prev(){ # remove o -prev apos sucesso
  local OLD="$1" PREV
  PREV="$(cat "$STATE_DIR/prev-$OLD" 2>/dev/null || true)"
  [ -n "$PREV" ] && docker rm -f "$PREV" >/dev/null 2>&1 || true
  rm -f "$STATE_DIR/prev-$OLD"
}

### ---- 4. DRY-RUN: so mostra as duas receitas e sai ----------------------
if [ "$DRY_RUN" = "1" ]; then
  log "== DRY-RUN: HOMOLOG =="; rebuild_container "$HOMOLOG_CONTAINER" "$NEW_IMAGE" || log "(aviso) homolog nao inspecionavel"
  if [ "${HOMOLOG_ONLY:-0}" != "1" ]; then
  log "== DRY-RUN: PROD =="   ; rebuild_container "$PROD_CONTAINER"    "$NEW_IMAGE" || log "(aviso) prod nao inspecionavel"
  else
    log "DRY-RUN: HOMOLOG_ONLY=1 - producao fora do plano"
  fi
  log "DRY-RUN concluido. NADA foi alterado. Imagem que seria usada: $NEW_IMAGE"
  echo "DRYRUN_OK $TS alvo=${REMOTE_SHA:-${DEPLOY_IMAGE:-unknown}}" > "$STATE_DIR/last-status"
  exit 0
fi

### ---- 5. HOMOLOGACAO -----------------------------------------------------
log "===== HOMOLOGACAO ====="
rebuild_container "$HOMOLOG_CONTAINER" "$NEW_IMAGE" || fail "falha ao recriar homolog"
HPORT="$(get_hostport "$HOMOLOG_CONTAINER")"; HPORT="${HPORT:-5000}"
if ! healthcheck "$HPORT"; then
  log "Homolog NAO passou no healthcheck -> revertendo homolog. PRODUCAO NAO FOI TOCADA."
  rollback "$HOMOLOG_CONTAINER" || true
  fail "homolog falhou -> deploy abortado antes de producao"
fi
if [ "${HOMOLOG_ONLY:-0}" != "1" ]; then
  cleanup_prev "$HOMOLOG_CONTAINER"
fi
log "Homolog OK."

if [ "${HOMOLOG_ONLY:-0}" = "1" ]; then
  log "HOMOLOG_ONLY: homologação concluída; produção não alterada."
  exit 0
fi

### ---- 6. PRODUCAO (so chega aqui se a homolog passou) --------------------
log "===== PRODUCAO ====="
rebuild_container "$PROD_CONTAINER" "$NEW_IMAGE" || fail "falha ao recriar prod"
PPORT="$(get_hostport "$PROD_CONTAINER")"; PPORT="${PPORT:-5001}"
if ! healthcheck "$PPORT"; then
  log "PRODUCAO falhou no healthcheck -> ROLLBACK AUTOMATICO"
  if ! rollback "$PROD_CONTAINER"; then
    fail "ROLLBACK FALHOU - INTERVENCAO MANUAL NECESSARIA"
  fi
  sleep 3
  if healthcheck "$PPORT"; then
    log "Rollback OK: producao restaurada na versao anterior."
  else
    log "ATENCAO: producao pode estar instavel mesmo apos rollback."
  fi
  fail "deploy abortado: prod nao subiu; rollback aplicado"
fi
cleanup_prev "$PROD_CONTAINER"

### ---- 7. Sucesso ---------------------------------------------------------
[ -z "${DEPLOY_IMAGE:-}" ] && echo "${REMOTE_SHA:-}" > "$STATE_DIR/last-deployed-sha"
echo "OK $TS imagem=$NEW_IMAGE commit=${REMOTE_SHA:-$NEW_IMAGE}" > "$STATE_DIR/last-status"
log "===== DEPLOY COMPLETO ====="
log "Imagem $NEW_IMAGE no ar em HOMOLOG + PROD. commit=${REMOTE_SHA:-$NEW_IMAGE}"

# limpeza: mantem as 3 imagens main-* mais recentes
docker images "$IMAGE_REPO" --format '{{.Tag}} {{.ID}}' \
  | grep '^main-' | tail -n +4 | awk '{print $2}' \
  | xargs -r docker rmi >/dev/null 2>&1 || true

exit 0
