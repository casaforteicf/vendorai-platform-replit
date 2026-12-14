import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import test from "node:test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(root + path, "utf8");
const scripts = [
  "scripts/vendi-contabo-operator",
  "scripts/vendi04-release-runner.sh",
  "scripts/vendi04-release-preflight.sh",
  "scripts/vendi04-controlled-release.sh",
  "scripts/vendi04-isolated-release-drill.sh",
  "scripts/infra/test-sha.sh",
  "scripts/tests/vendi-lease-isolated.sh",
];

test("all host operator shell scripts pass bash -n", () => {
  for (const file of scripts) {
    const result = spawnSync("bash", ["-n", root + file], { encoding: "utf8" });
    assert.equal(result.status, 0, file + ": " + result.stderr);
  }
});

test("operator registration is immutable and validates source paths", () => {
  const op = read("scripts/vendi-contabo-operator");
  assert.match(op, /if \[\[ "\$ACTION" == "registerLot" \]\]/);
  assert.match(op, /LOT_ALREADY_REGISTERED/);
  assert.match(op, /DOCKERFILE_NOT_IN_COMMIT/);
  assert.match(op, /INVALID_SOURCE_PATH/);
  assert.match(op, /LEGACY_LOT_PROTECTED/);
});

test("build is asynchronous, runs preflight and records the exact image", () => {
  const op = read("scripts/vendi-contabo-operator");
  const preflight = read("scripts/vendi04-release-preflight.sh");
  const runner = read("scripts/vendi04-release-runner.sh");
  assert.match(op, /systemd-run --unit=/);
  assert.match(op, /MemoryMax=6G/);
  assert.match(op, /STATUS=BUILD_QUEUED/);
  assert.match(op, /vendi04-release-preflight "\$LOT"/);
  assert.match(preflight, /PREFLIGHT_BLOCKED_LOW_DISK/);
  assert.match(preflight, /NEW_IMAGE_BUILD_CAPACITY/);
  assert.match(preflight, /vendorai-prod-api-final/);
  assert.match(preflight, /vendi-mcp/);
  assert.match(preflight, /VENDI04_RELEASE_PREFLIGHT_PASSED_HEALTH_AND_WORKSPACE_ONLY/);
  assert.match(runner, /flock -n 8/);
  assert.match(runner, /vendi04-release-preflight "\$LOT"/);
  assert.match(runner, /git -c safe\.directory="\$REPO" -C "\$REPO" archive "\$SHA"/);
  assert.match(runner, /docker build --pull=false/);
  assert.match(runner, /IMAGE_ID/);
  assert.match(runner, /STATUS=BUILT_NOT_DEPLOYED/);
  assert.match(runner, /VENDI04_BUILD_SUCCEEDED_NO_DEPLOY/);
});

test("non-legacy homologation verifies the exact manifest and uses homolog-only deploy", () => {
  const op = read("scripts/vendi-contabo-operator");
  assert.match(op, /HOMOLOG_DEPLOY_START/);
  assert.match(op, /HOMOLOG_ONLY=1/);
  assert.match(op, /HOMOLOG_IMAGE_SHA_MISMATCH/);
  assert.match(op, /HOMOLOG_SMOKE_PASSED_LOT=/);
  assert.match(op, /BUILD_SHA_NOT_VERIFIED/);
  assert.match(op, /vendorai-homolog-api/);
  assert.match(op, /vendi04-controlled-release publish "\$LOT"/);
  assert.match(op, /vendi04-controlled-release rollback "\$LOT"/);
});

test("production promotion requires same SHA, image ID and fresh receipt, plus cron lock", () => {
  const script = read("scripts/vendi04-controlled-release.sh");
  const verify = script.indexOf("TECHNICAL_TEST_RECEIPT_REQUIRED");
  const publish = script.indexOf('docker create --name "$NEXT"');
  assert.ok(verify > 0 && publish > verify, "verification must occur before container replacement");
  for (const token of ["TECHNICAL_TEST_RECEIPT_MISMATCH", "TECHNICAL_TEST_IMAGE_DIGEST_MISMATCH",
    "TECHNICAL_TEST_RECEIPT_EXPIRED", "SHARED_DEPLOY_LOCK_NOT_PROVISIONED",
    "AUTOMATIC_DEPLOY_IN_PROGRESS"]) assert.ok(script.includes(token), token);
});

test("mission approval is restricted to administrators", () => {
  const routes = read("artifacts/api-server/src/routes/vendi.ts");
  assert.ok(routes.includes('router.post("/vendi/missions/:id/approve", requireRole("super_admin", "tenant_admin")'));
});

test("mission lease migration is explicit and supervisor renews it", () => {
  const sql = read("lib/db/migrations/202610272240_vendi_mission_leases.sql");
  const supervisor = read("artifacts/api-server/src/services/vendi-mission-supervisor.ts");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS vendi_mission_leases/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(supervisor, /VENDI_MISSION_ALREADY_RUNNING/);
  assert.match(supervisor, /VENDI_MISSION_LEASE_LOST/);
  assert.match(supervisor, /DELETE FROM vendi_mission_leases/);
});

test("failed rollback health restores previous production before incident escalation", () => {
  const script = read("scripts/vendi04-controlled-release.sh");
  assert.ok(script.includes("ROLLBACK_BACKUP_UNHEALTHY_RESTORING_ORIGINAL"));
  assert.ok(script.includes("ROLLBACK_BACKUP_UNHEALTHY_ORIGINAL_RESTORED"));
  assert.ok(script.includes("ROLLBACK_HEALTH_FAILED_MANUAL_RECOVERY_REQUIRED"));
  const originalRename = script.indexOf('docker rename "$REPLACED" "$CURRENT"', script.indexOf("ROLLBACK_BACKUP_UNHEALTHY_RESTORING_ORIGINAL"));
  const recovered = script.indexOf("ROLLBACK_BACKUP_UNHEALTHY_ORIGINAL_RESTORED");
  assert.ok(originalRename > 0 && recovered > originalRename, "must put original container back first");
});

test("publish fails closed on changed database migrations and schema without compatible rollback proof", () => {
  const script = read("scripts/vendi04-controlled-release.sh");
  const baseline = script.indexOf("PRODUCTION_SOURCE_REVISION_UNKNOWN");
  const schemaDiff = script.indexOf('diff --name-only "$BASE_SHA" "$SHA" -- lib/db/migrations lib/db/src/schema');
  const review = script.indexOf("SCHEMA_CHANGE_REVIEW_REQUIRED");
  const containerSwap = script.indexOf('docker stop "$CURRENT"', script.indexOf("# Publish only an image"));
  assert.ok(baseline >= 0 && schemaDiff > baseline && review > schemaDiff && containerSwap > review);
  for (const token of [
    "RELEASE_SOURCE_NOT_DESCENDANT_OF_PRODUCTION",
    "SCHEMA_COMPATIBILITY_EVIDENCE_MISMATCH",
    "STATUS=ROLLBACK_COMPATIBILITY_VERIFIED",
  ]) assert.ok(script.includes(token), token);
});

test("no bulk Docker prune is part of unattended release scripts", () => {
  for (const path of scripts) {
    const content = read(path);
    assert.doesNotMatch(content, /docker\s+(?:system|image|volume|builder)\s+prune/);
  }
});

test("remote test executor uses the shared build lock, offline store and full API typecheck", () => {
  const script = read("scripts/infra/test-sha.sh");
  assert.match(script, /RESOURCE_LOCK=\/run\/lock\/vendi-release-global-build\.lock/);
  assert.match(script, /flock -n 7/);
  assert.match(script, /TEST_MEMORY="\$\{VENDORAI_TEST_MEMORY:-8g\}"/);
  assert.match(script, /NODE_OPTIONS=--max-old-space-size=6144/);
  assert.match(script, /run typecheck:libs &&/);
  assert.match(script, /--filter @workspace\/api-server typecheck/);
  assert.match(script, /scripts\/tests\/vendi-autonomia-integrada\.test\.mjs/);
  assert.match(script, /scripts\/tests\/vendi-contabo-operator-status\.test\.mjs/);
  assert.match(script, /cp -a --reflink=always/);
  assert.doesNotMatch(script, /cp -a --reflink=auto/);
  assert.match(script, /COW_UNAVAILABLE_USING_READONLY_OFFLINE_STORE/);
  assert.match(script, /STORE_MOUNT="\$STORE_MOUNT,readonly"/);
  assert.match(script, /CACHE_FILL_BLOCKED_READONLY_SHARED_STORE/);
  assert.doesNotMatch(script, /cp -a "\$STORE/);
  assert.match(script, /trap cleanup_workspace EXIT/);
  assert.match(script, /rm -rf -- "\$RUN\/work" "\$RUN\/store"/);
});

test("successive release guard permits exactly one matching active predecessor", () => {
  const release = read("scripts/vendi04-controlled-release.sh");
  assert.match(release, /PREVIOUS_PUBLISHED_RECORD=""/);
  assert.match(release, /record_image.*==.*active_pre_publish/);
  assert.match(release, /MULTIPLE_ACTIVE_RELEASE_RECORDS/);
  assert.match(release, /STATUS=SUPERSEDED/);
  assert.match(release, /prior_superseded=1/);
  assert.match(release, /STATUS=SUPERSEDED\$\/STATUS=PUBLISHED/);
  assert.ok(
    release.indexOf("s/^STATUS=PUBLISHED$/STATUS=SUPERSEDED/") > release.indexOf('[[ "$ok" == 1 ]]'),
    "prior release must not be superseded before candidate health passes",
  );
  assert.ok(release.includes('rm -f "$STATE"'), "failed release must clear new release state");
});

test("production lock checks the existing Contabo BASE/LOCK script and actual fd9 flock", () => {
  const release = read("scripts/vendi04-controlled-release.sh");
  assert.ok(release.includes('SHARED_LOCK_CONFIG=/etc/vendorai/vendi-shared-deploy-lock.path'));
  assert.ok(release.includes('[[ "$SHARED_LOCK" == "/opt/vendorai/deploy.lock" ]]'));
  assert.ok(release.includes("grep -Fxq 'BASE=\"/opt/vendorai\"'"));
  assert.ok(release.includes("grep -Fxq 'LOCK=\"$BASE/deploy.lock\"'"));
  assert.ok(release.includes("9>[[:space:]]*"));
  assert.ok(release.includes("[$]LOCK"));
  assert.ok(release.includes("flock[[:space:]]+-n[[:space:]]+9"));
  assert.ok(release.includes("SHARED_DEPLOY_LOCK_NOT_IN_CRON_SCRIPT"));
  assert.ok(release.includes('exec 8>"$SHARED_LOCK"'));
});

// O release center atual (main) usa o fluxo de PR/auto-deploy e não emite o
// RELEASE_RECEIPT_JSON do desenho do PR #3657; esse desenho depende de um
// MCP/operator que o host vigente não expõe. A reconciliação desse fluxo
// permanece pendente e não é imposta por este gate de operador.
