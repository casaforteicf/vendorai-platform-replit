#!/usr/bin/env node
/**
 * ARQ-021/013 — smoke test somente leitura do Arqdor.
 *
 * Uso:
 *   ARQ_BASE_URL=https://app.appvendorai.com ARQ_TOKEN=<jwt> node scripts/smoke-arqdor.mjs
 *
 * Não cria, altera, aprova, gera render nem dispara custo. Apenas GETs.
 * Códigos: 0 = tudo ok; 1 = alguma checagem falhou; 2 = configuração ausente.
 */
const baseUrl = (process.env.ARQ_BASE_URL ?? "https://app.appvendorai.com").replace(/\/$/, "");
const token = (process.env.ARQ_TOKEN ?? "").trim();

if (!token) {
  console.error("ARQ_TOKEN ausente. Informe um JWT de tenant_admin/super_admin.");
  process.exit(2);
}

const checks = [
  { name: "healthz (público)", path: "/api/auth/healthz", auth: false, expect: data => data?.status === "ok" },
  { name: "ai-health", path: "/api/arch/ai-health", expect: data => data?.success === true && Boolean(data?.render_queue) },
  { name: "audit-diagnostics (super_admin)", path: "/api/arch/audit-diagnostics", expect: data => Boolean(data?.migrations) && Boolean(data?.counts) },
  { name: "conciliação de orçamento", path: "/api/arch/orcamento/legacy-reconciliation", expect: data => Array.isArray(data?.projects) },
  { name: "candidatos a expiração", path: "/api/arch/concept-projects/archive-candidates?days=90", expect: data => Array.isArray(data?.candidates) },
];

let failures = 0;
for (const check of checks) {
  const started = Date.now();
  try {
    const response = await fetch(`${baseUrl}${check.path}`, {
      headers: check.auth === false ? {} : { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    });
    const body = await response.json().catch(() => ({}));
    const ok = response.ok && check.expect(body);
    const ms = Date.now() - started;
    console.log(`${ok ? "PASS" : "FAIL"} ${check.path} (${response.status}, ${ms}ms)`);
    if (!ok) {
      failures += 1;
      console.log(`      resposta: ${JSON.stringify(body).slice(0, 300)}`);
    }
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${check.path} (${error instanceof Error ? error.message : String(error)})`);
  }
}

if (failures > 0) {
  console.error(`\n${failures} checagem(ns) falharam.`);
  process.exit(1);
}
console.log("\nTodas as checagens read-only passaram.");
