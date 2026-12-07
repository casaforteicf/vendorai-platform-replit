#!/usr/bin/env node
/**
 * ARQDOR-1207 — varredura somente-leitura dos endpoints GET do Arqdor.
 *
 * Serve como rede de segurança de regressão: descobre as rotas GET direto do
 * código-fonte (sem lista mantida à mão), autentica com um usuário de teste e
 * reporta qualquer resposta 5xx. Só faz GET — não cria, não altera, não gera
 * render e não chama IA paga.
 *
 * Uso:
 *   ARQ_BASE_URL=https://app.appvendorai.com \
 *   ARQ_EMAIL=arq1207.teste@vendor.ai \
 *   ARQ_PASSWORD='<senha>' \
 *   node scripts/arqdor-get-sweep.mjs
 *
 * Flags:
 *   --from-source <dir>  diretório das rotas (padrão: ../src/routes)
 *   --routes <arquivo>   lista de caminhos (uma por linha) em vez de varrer o código
 *   --timeout <ms>       timeout por requisição (padrão 20000)
 *
 * Exit code: 0 = nenhum 5xx; 1 = houve 5xx; 2 = configuração ausente.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const baseUrl = (process.env.ARQ_BASE_URL ?? "https://app.appvendorai.com").replace(/\/$/, "");
const email = process.env.ARQ_EMAIL ?? "";
const password = process.env.ARQ_PASSWORD ?? "";
const timeoutMs = Number(arg("--timeout") ?? 20_000);

if (!email || !password) {
  console.error("ARQ_EMAIL e ARQ_PASSWORD são obrigatórios.");
  process.exit(2);
}

function discoverRoutes() {
  const explicit = arg("--routes");
  if (explicit) {
    return fs.readFileSync(explicit, "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
  }
  const dir = arg("--from-source") ?? path.resolve(here, "../src/routes");
  if (!fs.existsSync(dir)) {
    console.error(`diretório de rotas não encontrado: ${dir}`);
    process.exit(2);
  }
  const found = new Set();
  for (const file of fs.readdirSync(dir)) {
    if (!/^arch.*\.ts$/.test(file)) continue;
    const source = fs.readFileSync(path.join(dir, file), "utf8");
    for (const match of source.matchAll(/\.get\(\s*"(\/[^"]*)"/g)) found.add(match[1]);
  }
  return [...found].sort();
}

function buildUrl(route, projectId) {
  const rand = "00000000-0000-4000-8000-0000000000aa";
  let url = `/api${route}`;
  for (const key of ["projetoId", "projectId"]) url = url.split(`:${key}`).join(projectId);
  url = url.split(":id").join(projectId);
  for (const key of ["obraId", "cenaId", "solId", "renderId", "budgetId", "specObjectId", "itemId", "versaoId", "fornecedorId", "cena_id", "tag", "slug"]) {
    url = url.split(`:${key}`).join(rand);
  }
  return url;
}

const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email, password }),
});
const login = await loginResponse.json().catch(() => ({}));
if (!login?.token) {
  console.error(`login falhou (HTTP ${loginResponse.status}): ${JSON.stringify(login).slice(0, 200)}`);
  process.exit(2);
}

const projectsResponse = await fetch(`${baseUrl}/api/arch/projetos`, {
  headers: { Authorization: `Bearer ${login.token}` },
});
const projects = await projectsResponse.json().catch(() => []);
const projectId = Array.isArray(projects) ? projects[0]?.id : projects?.projetos?.[0]?.id;
if (!projectId) {
  console.error("nenhum projeto disponível para servir de base à varredura");
  process.exit(2);
}

const routes = discoverRoutes();
const counts = new Map();
const failures = [];

for (const route of routes) {
  const url = buildUrl(route, projectId);
  const started = Date.now();
  try {
    const response = await fetch(`${baseUrl}${url}`, {
      headers: { Authorization: `Bearer ${login.token}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const code = response.status;
    counts.set(code, (counts.get(code) ?? 0) + 1);
    if (code >= 500) {
      const body = (await response.text()).slice(0, 180).replace(/\s+/g, " ");
      failures.push({ code, url, body });
    }
    process.stdout.write(`${String(code).padEnd(3)} ${Date.now() - started}ms ${url}\n`);
  } catch (error) {
    counts.set("ERR", (counts.get("ERR") ?? 0) + 1);
    failures.push({ code: "ERR", url, body: error instanceof Error ? error.message : String(error) });
  }
}

console.log(`\nrotas=${routes.length}`);
for (const [code, n] of [...counts.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) {
  console.log(`  HTTP ${code} -> ${n}`);
}

if (failures.length > 0) {
  console.log(`\n${failures.length} resposta(s) 5xx/erro:`);
  for (const f of failures) console.log(`  ${f.code} ${f.url} :: ${f.body}`);
  process.exit(1);
}
console.log("\nsem 5xx.");
