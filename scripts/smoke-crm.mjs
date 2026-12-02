#!/usr/bin/env node
/**
 * Smoke não destrutivo do CRM (lote CRM-PIPELINE-CONFIABILIDADE — Fase 3).
 *
 * Não cria nem altera dados: valida que a release em execução tem o contrato
 * novo de movimentação (`POST /api/deals/:id/move` respondendo JSON com
 * `DEAL_NOT_FOUND` para um id inexistente — na release antiga a rota não existe).
 *
 * Uso:
 *   SMOKE_EMAIL=... SMOKE_PASSWORD=... node scripts/smoke-crm.mjs
 *   SMOKE_BASE_URL=http://127.0.0.1:5000 ... (homologação)
 */
const BASE = (process.env.SMOKE_BASE_URL || "https://app.appvendorai.com").replace(/\/$/, "");
const EMAIL = process.env.SMOKE_EMAIL;
const PASSWORD = process.env.SMOKE_PASSWORD;

if (!EMAIL || !PASSWORD) {
  console.error("Defina SMOKE_EMAIL e SMOKE_PASSWORD (usuário de teste).");
  process.exit(2);
}

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
}

async function request(path, options = {}) {
  const response = await fetch(`${BASE}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status: response.status, body, text };
}

async function main() {
  const health = await request("/api/auth/healthz").catch((error) => ({ status: 0, error }));
  record("API responde em /api/auth/healthz", health.status === 200, `status ${health.status}`);

  const login = await request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  record("login do usuário de teste", login.status === 200 && Boolean(login.body?.token), `status ${login.status}`);
  if (!login.body?.token) return finish();

  const token = login.body.token;
  const tenantId = login.body?.user?.tenantId;
  const auth = { Authorization: `Bearer ${token}` };

  const stages = await request(`/api/tenants/${tenantId}/pipeline-stages?pipeline=parceiros`, { headers: auth });
  record(
    "catálogo de etapas (parceiros)",
    stages.status === 200 && Array.isArray(stages.body) && stages.body.length > 0,
    `status ${stages.status}, ${Array.isArray(stages.body) ? stages.body.length : 0} etapas`,
  );

  const move = await request("/api/deals/00000000-0000-0000-0000-000000000000/move", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({}),
  });
  const moveContractOk = move.status === 404 && move.body?.code === "DEAL_NOT_FOUND";
  record(
    "contrato novo: POST /api/deals/:id/move existe",
    moveContractOk,
    moveContractOk ? "rota presente" : `status ${move.status} / ${move.body?.code ?? "sem code"}`,
  );

  finish();
}

function finish() {
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} verificações ok.`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error("Smoke falhou:", error);
  process.exit(1);
});
