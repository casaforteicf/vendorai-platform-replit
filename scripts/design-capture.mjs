#!/usr/bin/env node
/* Captura dos cenários de referência (D-01/D-02).
 *
 * Uso:
 *   node scripts/design-capture.mjs --dry-run
 *   DESIGN_CAPTURE_BASE_URL=https://homolog... \
 *   DESIGN_CAPTURE_EMAIL=... DESIGN_CAPTURE_PASSWORD=... \
 *   node scripts/design-capture.mjs [--scenario=C1,C2] [--out-dir docs/design/evidencias/atual]
 *
 * Requisitos: Chromium (DESIGN_CAPTURE_CHROME) e puppeteer-core em artifacts/api-server.
 * Nunca aponta para produção: o script recusa base URL de produção (app.appvendorai.com).
 * Falha de captura vira item em `failures` no manifest — nunca imagem vazia aceita.
 */

import { createRequire } from "node:module";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_VERSION = "1.0.0";
const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));

function arg(name, fallback) {
  const found = process.argv.find((item) => item.startsWith(`--${name}=`));
  return found ? found.slice(name.length + 3) : fallback;
}

const dryRun = process.argv.includes("--dry-run");
const outDir = path.resolve(root, arg("out-dir", "docs/design/evidencias/atual"));
const only = (arg("scenario", "") || "")
  .split(",")
  .map((item) => item.trim().toUpperCase())
  .filter(Boolean);

const configPath = path.join(root, "design.config.json");
if (!existsSync(configPath)) {
  console.error("[capture] design.config.json ausente");
  process.exit(2);
}

let config;
try {
  config = JSON.parse(readFileSync(configPath, "utf8"));
} catch (error) {
  console.error(`[capture] design.config.json inválido: ${error.message}`);
  process.exit(2);
}

const scenarios = config.scenarios.filter((scenario) => only.length === 0 || only.includes(scenario.id));
if (scenarios.length === 0) {
  console.error(`[capture] nenhum cenário para o filtro: ${only.join(",") || "(todos)"}`);
  process.exit(2);
}

const baseArg = arg("base", process.env[config.baseUrlEnv] ?? "");
if (baseArg && /app\.appvendorai\.com/i.test(baseArg)) {
  console.error("[capture] recusado: a captura não roda contra produção (app.appvendorai.com)");
  process.exit(2);
}

function resolveChrome() {
  const fromEnv = process.env[config.chromeEnv] ?? process.env.PUPPETEER_EXECUTABLE_PATH;
  const candidates = [
    fromEnv,
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/nix/store/qa9cnw4v5xkxyip6mb9kxqfq1z4x2dx1-chromium-138.0.7204.100/bin/chromium-browser",
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function loadPuppeteer() {
  const require = createRequire(import.meta.url);
  const searchPaths = [process.env.DESIGN_CAPTURE_MODULES, path.join(root, "artifacts/api-server"), root].filter(Boolean);
  try {
    return require(require.resolve("puppeteer-core", { paths: searchPaths }));
  } catch {
    return null;
  }
}

function planOutputs() {
  const plan = [];
  for (const scenario of scenarios) {
    for (const viewport of config.viewports) {
      for (const theme of config.themes) {
        plan.push(path.join(outDir, `${scenario.id}-${viewport.name}-${theme}.png`));
      }
    }
  }
  return plan;
}

if (dryRun) {
  const chrome = resolveChrome();
  const puppeteer = loadPuppeteer();
  const plan = planOutputs();
  console.log(`[capture] dry-run · ${scenarios.length} cenários · ${config.viewports.length} viewports · ${config.themes.length} temas`);
  console.log(`[capture] imagens previstas: ${plan.length}`);
  console.log(`[capture] destino: ${path.relative(root, outDir)}`);
  console.log(`[capture] chromium: ${chrome ?? "NÃO ENCONTRADO (defina DESIGN_CAPTURE_CHROME)"}`);
  console.log(`[capture] puppeteer-core: ${puppeteer ? "disponível" : "NÃO ENCONTRADO (instale em artifacts/api-server)"}`);
  for (const scenario of scenarios) {
    const expected = config.viewports.length * config.themes.length;
    console.log(`[capture] ${scenario.id} ${scenario.route} → ${expected} imagens (${scenario.waitFor})`);
  }
  process.exit(chrome && puppeteer ? 0 : 3);
}

if (!baseArg) {
  console.error(`[capture] defina ${config.baseUrlEnv} (base de homologação)`);
  process.exit(2);
}

const chrome = resolveChrome();
if (!chrome) {
  console.error(`[capture] Chromium não encontrado; defina ${config.chromeEnv}`);
  process.exit(3);
}

const puppeteer = loadPuppeteer();
if (!puppeteer) {
  console.error("[capture] puppeteer-core não encontrado; rode pnpm install em artifacts/api-server");
  process.exit(3);
}

const baseUrl = baseArg.replace(/\/$/, "");
const authEnabled = config.auth?.enabled !== false;
const needsAuth = scenarios.some((scenario) => scenario.auth !== false);
const email = process.env[config.auth?.emailEnv ?? "DESIGN_CAPTURE_EMAIL"] ?? "";
const password = process.env[config.auth?.passwordEnv ?? "DESIGN_CAPTURE_PASSWORD"] ?? "";

const canLogin = Boolean(email && password);
if (authEnabled && needsAuth && !canLogin) {
  console.warn(`[capture] sem ${config.auth.emailEnv}/${config.auth.passwordEnv}: depende do auto-login da homologação`);
}

mkdirSync(outDir, { recursive: true });

const entries = [];
const failures = [];

function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

async function sleep(page, ms) {
  await page.evaluate((wait) => new Promise((resolve) => setTimeout(resolve, wait)), ms).catch(() => {});
}

/** Espera tolerante a navegação em andamento (auto-login da homologação redireciona). */
async function waitForReady(page, selector, timeout = 45_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      const found = await page.evaluate((sel) => Boolean(document.querySelector(sel)), selector);
      if (found) return;
    } catch {
      // execution context trocado por navegação: tenta de novo
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`seletor "${selector}" não apareceu em ${timeout}ms`);
}

async function login(page) {
  const loginPath = config.auth.loginPath ?? "/login";
  await page.goto(`${baseUrl}${loginPath}`, { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.waitForSelector(config.auth.selectors.email, { timeout: 20_000 });
  await page.type(config.auth.selectors.email, email, { delay: 10 });
  await page.type(config.auth.selectors.password, password, { delay: 10 });
  await Promise.all([
    page.click(config.auth.selectors.submit).catch(() => {}),
    page.waitForFunction((target) => window.location.pathname !== target, { timeout: 25_000 }, loginPath).catch(() => {}),
  ]);
  await page.waitForSelector("main, [data-app-shell]", { timeout: 20_000 });
}

async function resolveTarget(page, scenario) {
  const route = `${baseUrl}${scenario.route}`;
  if (scenario.kind !== "detail" || !scenario.detailFrom?.linkSelector) return route;
  await page.goto(route, { waitUntil: "domcontentloaded", timeout: 30_000 });
  try {
    await waitForReady(page, scenario.detailFrom.linkSelector, 8_000);
    const href = await page.$eval(scenario.detailFrom.linkSelector, (anchor) => anchor.getAttribute("href"));
    if (href) return href.startsWith("http") ? href : `${baseUrl}${href}`;
  } catch {
    // lista sem âncora: clica na primeira linha e usa a URL resultante
  }
  const rowSelector = scenario.detailFrom.rowSelector;
  if (!rowSelector) throw new Error(`sem link nem linha para abrir o detalhe de ${scenario.route}`);
  await page.click(rowSelector);
  await page.waitForFunction(() => /\/leads\/[^/]+/.test(window.location.pathname), { timeout: 20_000 });
  return page.url();
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: "new",
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  });

  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(30_000);
    page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));

    if (authEnabled && needsAuth && canLogin) {
      await login(page);
    }

    for (const scenario of scenarios) {
      if (scenario.skipReason) {
        failures.push({ scenario: scenario.id, skipped: true, error: scenario.skipReason });
        console.warn(`[capture] ${scenario.id} ignorado: ${scenario.skipReason}`);
        continue;
      }

      const blocked = Array.isArray(scenario.blockRequests) ? scenario.blockRequests : [];
      if (blocked.length > 0) {
        await page.setRequestInterception(true);
        page.removeAllListeners("request");
        page.on("request", (request) => {
          const matches = blocked.some((pattern) => request.url().includes(pattern));
          if (matches) request.abort().catch(() => {});
          else request.continue().catch(() => {});
        });
      } else if (page.isRequestInterceptionEnabled?.()) {
        await page.setRequestInterception(false);
      }

      let target;
      try {
        target = await resolveTarget(page, scenario);
      } catch (error) {
        failures.push({ scenario: scenario.id, stage: "resolve", error: String(error.message ?? error) });
        continue;
      }

      for (const viewport of config.viewports) {
        for (const theme of config.themes) {
          const file = path.join(outDir, `${scenario.id}-${viewport.name}-${theme}.png`);
          try {
            await page.setViewport({ width: viewport.width, height: viewport.height, deviceScaleFactor: 1 });
            await page.goto(target, { waitUntil: "domcontentloaded", timeout: 45_000 });
            await sleep(page, 1200);
            if (new URL(page.url()).pathname !== new URL(target).pathname) {
              // auto-login da homologação redireciona para /tad: volta à rota do cenário
              await page.goto(target, { waitUntil: "domcontentloaded", timeout: 45_000 });
            }
            await waitForReady(page, scenario.waitFor);
            await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "dark").catch(() => {});
            await sleep(page, 800);
            await page.screenshot({ path: file, fullPage: true });
            entries.push({
              scenario: scenario.id,
              route: scenario.route,
              url: target,
              viewport: viewport.name,
              theme,
              file: path.relative(root, file),
              sha256: sha256(file),
              capturedAt: new Date().toISOString(),
            });
            console.log(`[capture] ${scenario.id} ${viewport.name} ${theme} ok`);
          } catch (error) {
            failures.push({ scenario: scenario.id, viewport: viewport.name, theme, error: String(error.message ?? error) });
            console.error(`[capture] ${scenario.id} ${viewport.name} ${theme} falhou: ${error.message}`);
          }
        }
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }

  let commit = "desconhecido";
  try {
    commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    // sem git: segue com "desconhecido"
  }

  const manifest = {
    meta: {
      script: "design-capture",
      version: SCRIPT_VERSION,
      generatedAt: new Date().toISOString(),
      commit,
      baseUrl,
      chrome,
      outDir: path.relative(root, outDir),
    },
    entries,
    failures,
  };

  writeFileSync(path.join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  console.log(`[capture] ${entries.length} imagens · ${failures.length} falhas`);
  console.log(`[capture] manifest: ${path.relative(root, path.join(outDir, "manifest.json"))}`);
  process.exit(failures.length === 0 ? 0 : 1);
})().catch((error) => {
  console.error(`[capture] erro fatal: ${error.stack ?? error}`);
  process.exit(1);
});
