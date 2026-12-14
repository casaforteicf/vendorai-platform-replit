#!/usr/bin/env bash
set -Eeuo pipefail
# Usage: test-sha.sh PR BRANCH SHA api|frontend|full|crm|mcp
if [ "$#" -ne 4 ] || ! [[ "$1" =~ ^[1-9][0-9]*$ && "$2" =~ ^[a-zA-Z0-9][a-zA-Z0-9._/-]*$ && "$3" =~ ^[a-fA-F0-9]{40}$ && "$4" =~ ^(api|frontend|full|crm|mcp)$ ]]; then
  echo "Usage: test-sha.sh PR BRANCH FULL_SHA api|frontend|full|crm|mcp" >&2; exit 64
fi
PR="$1"; BRANCH="$2"; SHA="$3"; SUITE="$4"
case "$BRANCH" in *..*|/*|*/|*'//'*) echo "Invalid branch" >&2; exit 64;; esac
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
# Tests share the existing host build/homologation semaphore. Provision the lock
# once administratively; never replace its inode while an operation may hold it.
RESOURCE_LOCK=/run/lock/vendi-release-global-build.lock
[[ -f "$RESOURCE_LOCK" && ! -L "$RESOURCE_LOCK" ]] || { echo TEST_RESOURCE_LOCK_NOT_PROVISIONED; exit 75; }
exec 7<"$RESOURCE_LOCK"
flock -n 7 || { echo BUILD_OR_TEST_IN_PROGRESS; exit 75; }
FREE_KB=$(df -Pk "$ROOT" | awk 'NR==2 {print $4}')
MEM_KB=$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)
SWAP_TOTAL_KB=$(awk '/^SwapTotal:/ {print $2}' /proc/meminfo)
SWAP_FREE_KB=$(awk '/^SwapFree:/ {print $2}' /proc/meminfo)
[[ "$FREE_KB" =~ ^[0-9]+$ && "$MEM_KB" =~ ^[0-9]+$ && "$SWAP_TOTAL_KB" =~ ^[0-9]+$ && "$SWAP_FREE_KB" =~ ^[0-9]+$ ]] || { echo RESOURCE_METRICS_UNAVAILABLE; exit 75; }
if (( FREE_KB < 8388608 || MEM_KB < 8388608 || (SWAP_TOTAL_KB > 0 && (SWAP_TOTAL_KB-SWAP_FREE_KB)*100/SWAP_TOTAL_KB > 75) )); then
  echo TEST_BLOCKED_RESOURCE_PRESSURE; exit 75
fi
if ! git remote get-url origin | grep -Eq '^(git@github.com:|https://github.com/)casaforteicf/vendorai-platform-replit(\.git)?$'; then
  echo "Unexpected Git remote" >&2; exit 65
fi
IMAGE="node:24-bookworm-slim"
PNPM_DIR="/home/vendorai/.cache/node/corepack/v1/pnpm/10.26.1"
PNPM_MOUNT="type=bind,src=$PNPM_DIR,dst=/opt/pnpm,readonly"
# Full API typecheck OOMs with Node's default ~2 GiB heap. The host has 23 GiB
# and the global build lock serializes runs, so allow the typecheck container
# to use 8 GiB and give tsc a 6 GiB heap. Override only for incident tuning.
TEST_MEMORY="${VENDORAI_TEST_MEMORY:-8g}"
TEST_SWAP="${VENDORAI_TEST_SWAP:-$TEST_MEMORY}"
# O pnpm sera chamado com Node diretamente, sem depender de Corepack
STORE="$(printenv VENDORAI_OFFLINE_STORE || true)"

[ -n "$STORE" ] && [ -d "$STORE" ] || { echo "VENDORAI_OFFLINE_STORE required" >&2; exit 69; }
# Accept either the pnpm store root or the existing v10 directory.
if [ "$(basename "$STORE")" = "v10" ]; then STORE="$(dirname "$STORE")"; fi
[ -d "$STORE/v10" ] || { echo "node /opt/pnpm/bin/pnpm.cjs v10 store missing at $STORE" >&2; exit 69; }
STORE="$(cd "$STORE" && pwd -P)"
# Keep Git, cache snapshots and evidence owned by the invoking user.
# Elevate ONLY Docker CLI operations when the daemon socket requires it.
if docker info >/dev/null 2>&1; then
  DOCKER_CMD=(docker)
elif sudo -n docker info >/dev/null 2>&1; then
  DOCKER_CMD=(sudo -n docker)
else
  echo "Docker unavailable: grant narrowly scoped Docker access to the operator" >&2
  exit 69
fi
"${DOCKER_CMD[@]}" image inspect "$IMAGE" >/dev/null || { echo "Build $IMAGE first" >&2; exit 69; }
OUT="$(pwd)/.test-evidence"
mkdir -p "$OUT"
RUN="$(mktemp -d "$OUT/pr-$PR-XXXXXXXX")"
mkdir -p "$RUN/work" "$RUN/logs" "$RUN/store"
# Evidence is retained, but disposable test data is always removed on exit.
# Never copy package caches across runs or leave extracted source trees behind.
cleanup_workspace() {
  [[ -n "${RUN:-}" && -d "$RUN" && ! -L "$RUN" ]] || return 0
  case "$RUN" in "$OUT"/pr-"$PR"-*) ;; *) echo UNSAFE_TEST_CLEANUP_PATH >&2; return 65;; esac
  rm -rf -- "$RUN/work" "$RUN/store"
}
trap cleanup_workspace EXIT
# Reuse only a hydrated ephemeral store for the SAME SHA, without copying or downloading.
REUSE="$(printenv VENDORAI_REUSE_STORE || true)"
READONLY_SHARED_STORE=0
if [ -n "$REUSE" ]; then
  REUSE="$(realpath -e "$REUSE")"
  case "$REUSE" in "$OUT"/pr-*/store) ;; *) echo "Refusing external store reuse" >&2; exit 65;; esac
  [ -d "$REUSE/v10" ] || { echo "Reusable store lacks v10" >&2; exit 65; }
  OLD_RUN="$(dirname "$REUSE")"
  grep -qx "sha=$SHA" "$OLD_RUN/manifest.txt" || { echo "Reusable store SHA mismatch" >&2; exit 65; }
  grep -qx "cache-fetch exit=0" "$OLD_RUN/results.txt" || { echo "Reusable store not hydrated" >&2; exit 65; }
  rmdir "$RUN/store"
  ln -s "$REUSE" "$RUN/store"
  READONLY_SHARED_STORE=1
else
  # The old '--reflink=auto' silently copied every package on ext4.
  # Require CoW reflinks; never fall back to a full duplicate of the PNPM cache.
  if cp -a --reflink=always "$STORE/." "$RUN/store/" >/dev/null 2>&1; then
    chmod -R u+rwX "$RUN/store"
  else
    # Common ext4 VPS disks cannot do CoW. Do NOT duplicate the entire
    # package cache: mount the original offline store read-only in Docker.
    rm -rf -- "$RUN/store"
    ln -s "$STORE" "$RUN/store"
    READONLY_SHARED_STORE=1
    echo "COW_UNAVAILABLE_USING_READONLY_OFFLINE_STORE"
  fi
fi
STORE_MOUNT="type=bind,src=$RUN/store,dst=/pnpm/store"
if [[ "$READONLY_SHARED_STORE" == 1 ]]; then
  STORE_MOUNT="$STORE_MOUNT,readonly"
fi
printf 'pr=%s\nbranch=%s\nsha=%s\nsuite=%s\nstarted=%s\n' "$PR" "$BRANCH" "$SHA" "$SUITE" "$(date -u +%FT%TZ)" >"$RUN/manifest.txt"
git fetch --no-tags origin "refs/pull/$PR/head" >"$RUN/logs/fetch-pr.log" 2>&1
PR_SHA="$(git rev-parse FETCH_HEAD)"
git fetch --no-tags origin "refs/heads/$BRANCH" >"$RUN/logs/fetch-branch.log" 2>&1
BRANCH_SHA="$(git rev-parse FETCH_HEAD)"
if [ "$PR_SHA" != "$SHA" ] || [ "$BRANCH_SHA" != "$SHA" ]; then
  echo "PR/branch/SHA mismatch; refusing execution" >&2; exit 65
fi
git archive "$SHA" | tar -x -C "$RUN/work"
chmod -R a+rwX "$RUN/work"
run() {
  name="$1"; shift
  set +e
  "${DOCKER_CMD[@]}" run --rm --cidfile "$RUN/logs/$name.cid" --network none --cap-drop ALL --security-opt no-new-privileges --pids-limit 256 --memory "$TEST_MEMORY" --memory-swap "$TEST_SWAP" --cpus 1     --user "$(id -u):$(id -g)" --tmpfs /tmp:rw,nosuid,size=256m     --mount "type=bind,src=$RUN/work,dst=/workspace"     --mount "$STORE_MOUNT" --mount "$PNPM_MOUNT"     -w /workspace -e CI=true -e HOME=/tmp -e PNPM_STORE_DIR=/pnpm/store "$IMAGE"     sh -c "$*" >"$RUN/logs/$name.log" 2>&1
  code=$?
  set -e
  printf '%s exit=%s\n' "$name" "$code" | tee -a "$RUN/results.txt"
}
# Optional, one-time networked cache fill, scoped to this disposable snapshot only.
# No secrets, Docker socket, shared writable store, lifecycle scripts, or official DB.
# The actual test phase continues with --network none.
if [ "${VENDORAI_PREPARE_OFFLINE:-0}" = "1" ]; then
  [[ "$READONLY_SHARED_STORE" == 0 ]] || {
    echo "CACHE_FILL_BLOCKED_READONLY_SHARED_STORE" >&2
    exit 75
  }
  set +e
  "${DOCKER_CMD[@]}" run --rm --network bridge --cap-drop ALL --security-opt no-new-privileges --pids-limit 256 --memory 4g --memory-swap 4g --cpus 1 \
    --user "$(id -u):$(id -g)" --tmpfs /tmp:rw,nosuid,size=256m \
    --mount "type=bind,src=$RUN/work,dst=/workspace" \
    --mount "$STORE_MOUNT" --mount "$PNPM_MOUNT" \
    -w /workspace -e CI=true -e HOME=/tmp -e PNPM_STORE_DIR=/pnpm/store \
    "$IMAGE" sh -c 'node /opt/pnpm/bin/pnpm.cjs fetch --frozen-lockfile --ignore-scripts --store-dir /pnpm/store' >"$RUN/logs/cache-fetch.log" 2>&1
  fetch_code=$?
  set -e
  printf 'cache-fetch exit=%s\n' "$fetch_code" | tee -a "$RUN/results.txt"
  if [ "$fetch_code" -ne 0 ]; then
    echo "Cache fill failed; no offline tests attempted" >&2
    exit "$fetch_code"
  fi
fi
run install "node /opt/pnpm/bin/pnpm.cjs install --offline --frozen-lockfile --ignore-scripts --store-dir /pnpm/store"
if ! grep -qx 'install exit=0' "$RUN/results.txt"; then echo "Install failed; downstream tests skipped"; exit 1; fi
# Targeted CRM unit tests: useful during cross-module TypeScript failures.
# Never qualifies as the global TypeScript gate or official homologation.
if [ "$SUITE" = crm ]; then
  run crm-vitest "node /opt/pnpm/bin/pnpm.cjs --filter @workspace/api-server exec vitest run src/lib/crm-lead-idempotency.test.ts src/lib/crm-lead-idempotency.nonfinite.test.ts src/lib/crm-partial-execution.test.ts src/lib/crm-relationship-history.test.ts src/routes/leads.restore.contract.test.ts"
fi
if [ "$SUITE" = mcp ] || [ "$SUITE" = full ]; then
  run vendi-operator-regression "node --test scripts/tests/vendi-autonomia-integrada.test.mjs scripts/tests/vendi-contabo-operator-status.test.mjs"
  run mcp-contract "node --test artifacts/cloudflare-mcp/vendi-crm-contract.test.mjs"
  run mcp-ts "node /opt/pnpm/bin/pnpm.cjs --filter @workspace/cloudflare-mcp typecheck"
  run mcp-build "node /opt/pnpm/bin/pnpm.cjs --filter @workspace/cloudflare-mcp build"
  if grep -qx 'mcp-build exit=0' "$RUN/results.txt"; then
    run mcp-oauth "node --test artifacts/cloudflare-mcp/oauth.test.mjs artifacts/cloudflare-mcp/tests/*.test.mjs"
  fi
fi
if [ "$SUITE" = api ] || [ "$SUITE" = full ]; then
  run api-ts "NODE_OPTIONS=--max-old-space-size=6144 node /opt/pnpm/bin/pnpm.cjs run typecheck:libs && NODE_OPTIONS=--max-old-space-size=6144 node /opt/pnpm/bin/pnpm.cjs --filter @workspace/api-server typecheck"
  run api-vitest "node /opt/pnpm/bin/pnpm.cjs --filter @workspace/api-server test"
  run api-build "node /opt/pnpm/bin/pnpm.cjs --filter @workspace/api-server build"
fi
if [ "$SUITE" = frontend ] || [ "$SUITE" = full ]; then
  run frontend-ts "node /opt/pnpm/bin/pnpm.cjs --filter @workspace/frontend typecheck"
  run frontend-build "node /opt/pnpm/bin/pnpm.cjs --filter @workspace/frontend build"
fi
printf 'finished=%s\n' "$(date -u +%FT%TZ)" >>"$RUN/manifest.txt"
echo "Evidence: $RUN"
if grep -qE 'exit=[1-9][0-9]*' "$RUN/results.txt"; then exit 1; fi
