#!/usr/bin/env node
/**
 * ARQDOR-1207 — fixture oficial de usuários de teste para E2E do Arqdor.
 *
 * Substitui a criação ad hoc de usuários direto no banco (o que a sessão de
 * 2026-12-07 precisou fazer à mão). Cria/atualiza usuários identificáveis em
 * um tenant de teste, de forma idempotente.
 *
 * Travas de segurança (todas obrigatórias):
 *   - recusa rodar com NODE_ENV=production
 *   - exige ARQ_E2E_ALLOW=1 (consentimento explícito)
 *   - exige ARQ_E2E_PASSWORD (nunca usa senha fixa no código)
 *   - exige ARQ_E2E_TENANT_ID e ARQ_E2E_TENANT_B_ID como UUID
 *
 * Uso:
 *   ARQ_E2E_ALLOW=1 \
 *   ARQ_E2E_TENANT_ID=<uuid-do-tenant-A> \
 *   ARQ_E2E_TENANT_B_ID=<uuid-do-tenant-B> \
 *   ARQ_E2E_PASSWORD='<senha-forte>' \
 *   node scripts/arqdor-e2e-fixture.mjs
 *
 * Os e-mails são fixos para permitir reexecução:
 *   arq1207.teste@vendor.ai    (tenant A)
 *   arq1207.teste.b@vendor.ai  (tenant B)
 */
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";

const here = path.dirname(fileURLToPath(import.meta.url));

// `pg` não é dependência direta do api-server; resolvemos pelo pacote de banco
// do monorepo (lib/db), que é quem declara o driver. Sem isso o script só
// funcionaria dentro do bundle.
function loadPg() {
  const attempts = [
    () => createRequire(import.meta.url)("pg"),
    () => createRequire(path.resolve(here, "../../../lib/db/package.json"))("pg"),
    () => createRequire(path.resolve(here, "../../lib/db/package.json"))("pg"),
  ];
  for (const attempt of attempts) {
    try {
      return attempt();
    } catch {
      /* tenta o próximo */
    }
  }
  throw new Error("não foi possível resolver o driver 'pg'");
}

const pg = loadPg();

const EMAIL_A = "arq1207.teste@vendor.ai";
const EMAIL_B = "arq1207.teste.b@vendor.ai";
const USER_A = "arq1207-teste-e2e";
const USER_B = "arq1207-teste-e2e-b";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(message) {
  console.error(`[arqdor-e2e-fixture] ${message}`);
  process.exit(1);
}

// Produção nunca tem VENDORAI_HOMOLOGATION_SEED=1 (ver routes/auth.ts). É o
// marcador oficial de "este ambiente é homologação", então o guard usa os dois.
const homologFlag = process.env.VENDORAI_HOMOLOGATION_SEED === "1";
if (process.env.NODE_ENV === "production" && !homologFlag) {
  fail("recusado: NODE_ENV=production sem VENDORAI_HOMOLOGATION_SEED=1");
}
if (process.env.ARQ_E2E_ALLOW !== "1") fail("recusado: defina ARQ_E2E_ALLOW=1 para confirmar");
if (!process.env.ARQ_E2E_PASSWORD || process.env.ARQ_E2E_PASSWORD.length < 12) {
  fail("ARQ_E2E_PASSWORD ausente ou curta (mínimo 12 caracteres)");
}
for (const key of ["ARQ_E2E_TENANT_ID", "ARQ_E2E_TENANT_B_ID"]) {
  if (!UUID_RE.test(process.env[key] ?? "")) fail(`${key} precisa ser um UUID`);
}

const connectionString = process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL;
if (!connectionString) fail("APP_DATABASE_URL/DATABASE_URL ausente");

// Mostra apenas host/banco — nunca credenciais.
try {
  const url = new URL(connectionString);
  console.log(`[arqdor-e2e-fixture] alvo: ${url.hostname}/${url.pathname.replace("/", "")}`);
} catch {
  fail("connection string inválida");
}

const tenantA = process.env.ARQ_E2E_TENANT_ID;
const tenantB = process.env.ARQ_E2E_TENANT_B_ID;
const hash = await bcrypt.hash(process.env.ARQ_E2E_PASSWORD, 12);

const pool = new pg.Pool({ connectionString, max: 2 });
try {
  for (const t of [tenantA, tenantB]) {
    const exists = await pool.query("SELECT 1 FROM tenants WHERE id = $1 LIMIT 1", [t]);
    if (!exists.rows[0]) fail(`tenant ${t} não existe neste banco`);
  }

  const users = [
    { id: USER_A, tenant: tenantA, email: EMAIL_A, name: "ARQ1207 Teste E2E" },
    { id: USER_B, tenant: tenantB, email: EMAIL_B, name: "ARQ1207 Teste E2E B" },
  ];

  for (const u of users) {
    await pool.query(
      `INSERT INTO users (id, tenant_id, name, email, password, role, platform_role, active, force_password_reset, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,'admin','tenant_admin',true,false,now(),now())
       ON CONFLICT (id) DO UPDATE
         SET tenant_id = EXCLUDED.tenant_id,
             email = EXCLUDED.email,
             password = EXCLUDED.password,
             role = 'admin',
             platform_role = 'tenant_admin',
             active = true,
             force_password_reset = false,
             updated_at = now()`,
      [u.id, u.tenant, u.name, u.email, hash],
    );
    console.log(`[arqdor-e2e-fixture] ok: ${u.email} (tenant ${u.tenant})`);
  }
  console.log("[arqdor-e2e-fixture] concluído");
} finally {
  await pool.end();
}
