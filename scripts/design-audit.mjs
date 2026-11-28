#!/usr/bin/env node
/* Auditoria estática de design (D-01).
 *
 * Mede, sem abrir browser:
 * - cor literal fora da camada de tokens (hex, rgb(), hsl());
 * - !important;
 * - estilo inline em JSX;
 * - seletor de tema (.dark) fora das folhas de tema;
 * - nomes de token duplicados entre folhas (bug de cascata);
 * - forma do design.config.json e existência das fichas de cenário.
 *
 * Uso:
 *   node scripts/design-audit.mjs [--out docs/design/auditoria-<data>.json] [--root .]
 *
 * Sai 0 com relatório gerado; sai 2 se a configuração dos cenários for inválida.
 * Não bloqueia merge nesta versão — o número é evidência para a rubrica (D1).
 */

import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_VERSION = "1.0.0";
const repoRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));

function arg(name, fallback) {
  const found = process.argv.find((item) => item.startsWith(`--${name}=`));
  return found ? found.slice(name.length + 3) : fallback;
}

const root = path.resolve(arg("root", repoRoot));
const today = new Date().toISOString().slice(0, 10);
const outPath = path.resolve(root, arg("out", `docs/design/auditoria-${today}.json`));

const SRC = path.join(root, "artifacts/frontend/src");
const SKIP_DIRS = new Set(["node_modules", "dist", ".git", "__tests__"]);
const TOKEN_LAYER_FILES = new Set(
  [
    "lib/vendor-brand/src/theme.css",
    "artifacts/frontend/src/styles/semantic-tokens.css",
    "artifacts/frontend/src/vendor-brand.css",
    "artifacts/frontend/src/dark-theme.css",
  ].map((item) => path.resolve(root, item)),
);

const RULES = [
  { id: "literalColor", label: "Cor literal fora da camada de tokens", test: /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\((?!\s*var\()/g },
  { id: "important", label: "!important", test: /!important/g },
  { id: "inlineStyle", label: "Estilo inline em JSX", test: /style=\{\{/g },
  { id: "themeOverride", label: ".dark fora de folha de tema", test: /\.dark\s+[^{,]+/g },
];

function walk(dir, files = []) {
  if (!existsSync(dir)) return files;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(full, files);
    } else if (/\.(css|ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

function countMatches(source, regex) {
  const matches = source.match(new RegExp(regex.source, regex.flags.includes("g") ? regex.flags : `${regex.flags}g`));
  return matches ? matches.length : 0;
}

function scanFile(file) {
  const source = readFileSync(file, "utf8");
  const relative = path.relative(root, file);
  const isCss = file.endsWith(".css");
  const allowed = TOKEN_LAYER_FILES.has(file);
  const rules = {};
  for (const rule of RULES) {
    if (rule.id === "inlineStyle" && !file.endsWith(".tsx")) continue;
    if (rule.id === "themeOverride" && !isCss) continue;
    if (allowed && (rule.id === "literalColor" || rule.id === "themeOverride")) continue;
    rules[rule.id] = countMatches(source, rule.test);
  }
  return { file: relative, rules };
}

function collectTokenDefinitions() {
  const definitions = new Map();
  const candidates = [
    "artifacts/frontend/src/styles/semantic-tokens.css",
    "lib/vendor-brand/src/theme.css",
    "artifacts/frontend/src/index.css",
    "artifacts/frontend/src/ui-standard.css",
    "artifacts/frontend/src/vendor-brand.css",
    "artifacts/frontend/src/dark-theme.css",
    "artifacts/frontend/src/vendorai-ui2.css",
  ];
  for (const relative of candidates) {
    const file = path.join(root, relative);
    if (!existsSync(file)) continue;
    const source = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const matches = source.match(/--[a-z0-9-]+\s*:/g) ?? [];
    for (const match of matches) {
      const name = match.replace(/\s*:$/, "");
      if (!definitions.has(name)) definitions.set(name, new Set());
      definitions.get(name).add(relative);
    }
  }
  return Object.fromEntries([...definitions.entries()].map(([name, files]) => [name, [...files]]));
}

function validateConfig() {
  const errors = [];
  const file = path.join(root, "design.config.json");
  if (!existsSync(file)) return { ok: false, errors: ["design.config.json ausente"] };

  let config;
  try {
    config = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    return { ok: false, errors: [`design.config.json inválido: ${error.message}`] };
  }

  if (config.version !== 1) errors.push("version deve ser 1");
  if (!Array.isArray(config.viewports) || config.viewports.length === 0) {
    errors.push("viewports ausente");
  } else {
    for (const viewport of config.viewports) {
      if (!viewport.name || !viewport.width || !viewport.height) errors.push(`viewport inválido: ${JSON.stringify(viewport)}`);
    }
  }
  if (!Array.isArray(config.themes) || config.themes.length !== 2) errors.push("themes deve listar os 2 temas");

  const scenarios = Array.isArray(config.scenarios) ? config.scenarios : [];
  if (scenarios.length !== 8) errors.push(`esperados 8 cenários, encontrados ${scenarios.length}`);

  const ids = new Set();
  for (const scenario of scenarios) {
    const label = scenario.id ?? "(sem id)";
    if (!scenario.id) errors.push("cenário sem id");
    if (ids.has(scenario.id)) errors.push(`id duplicado: ${scenario.id}`);
    ids.add(scenario.id);
    if (!scenario.name) errors.push(`${label}: sem nome`);
    if (!scenario.route) errors.push(`${label}: sem rota`);
    if (!scenario.waitFor) errors.push(`${label}: sem seletor de espera`);
    if (scenario.kind === "detail" && !scenario.detailFrom?.linkSelector) errors.push(`${label}: detalhe sem linkSelector`);
    if (scenario.auth !== false && scenario.kind === "page" && scenario.route === "/login") errors.push(`${label}: login não deve exigir autenticação`);
    if (scenario.ficha && !existsSync(path.join(root, scenario.ficha))) errors.push(`${label}: ficha ausente (${scenario.ficha})`);
  }
  for (const expected of ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8"]) {
    if (!ids.has(expected)) errors.push(`cenário faltando: ${expected}`);
  }

  return { ok: errors.length === 0, errors, scenarios: scenarios.length };
}

function checkSemanticLayerDuplicates(definitions) {
  const semantic = "artifacts/frontend/src/styles/semantic-tokens.css";
  const duplicates = [];
  for (const [name, files] of Object.entries(definitions)) {
    if (files.includes(semantic) && files.length > 1) duplicates.push({ name, files });
  }
  return duplicates;
}

function main() {
  const files = walk(SRC);
  const scanned = files.map(scanFile);

  const totals = Object.fromEntries(RULES.map((rule) => [rule.id, 0]));
  const byDirectory = {};
  const topFiles = [];

  for (const entry of scanned) {
    let total = 0;
    for (const rule of RULES) {
      const count = entry.rules[rule.id] ?? 0;
      totals[rule.id] += count;
      total += count;
    }
    if (total === 0) continue;
    const dir = path.dirname(entry.file);
    byDirectory[dir] = (byDirectory[dir] ?? 0) + total;
    topFiles.push({ file: entry.file, total, rules: entry.rules });
  }

  topFiles.sort((a, b) => b.total - a.total);

  const config = validateConfig();
  const definitions = collectTokenDefinitions();
  const duplicateTokens = checkSemanticLayerDuplicates(definitions);
  if (duplicateTokens.length > 0) {
    config.ok = false;
    config.errors = [
      ...(config.errors ?? []),
      ...duplicateTokens.map((item) => `token duplicado entre folhas: ${item.name} (${item.files.join(", ")})`),
    ];
  }

  let commit = "desconhecido";
  try {
    commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    // fora do git: mantém "desconhecido"
  }

  const report = {
    meta: {
      script: "design-audit",
      version: SCRIPT_VERSION,
      date: new Date().toISOString(),
      commit,
      scope: "artifacts/frontend/src",
      files: scanned.length,
    },
    summary: {
      total: Object.values(totals).reduce((sum, value) => sum + value, 0),
      totals,
      byDirectory: Object.fromEntries(Object.entries(byDirectory).sort((a, b) => b[1] - a[1])),
      topFiles: topFiles.slice(0, 25),
    },
    config: { ok: config.ok, scenarios: config.scenarios ?? 0, errors: config.errors ?? [] },
    duplicateTokens,
  };

  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  const markdownPath = outPath.replace(/\.json$/, ".md");
  const lines = [
    `# Auditoria de design — ${today}`,
    "",
    `- commit: \`${commit}\``,
    `- escopo: \`artifacts/frontend/src\` (${scanned.length} arquivos)`,
    `- script: v${SCRIPT_VERSION}`,
    `- configuração: ${config.ok ? "válida" : "inválida"}`,
    "",
    "## Totais",
    "",
    "| Regra | Ocorrências |",
    "|---|---|",
    ...RULES.map((rule) => `| ${rule.label} | ${totals[rule.id]} |`),
    `| **Total** | **${report.summary.total}** |`,
    "",
    "## Arquivos com mais ocorrências",
    "",
    "| Arquivo | Total |",
    "|---|---|",
    ...topFiles.slice(0, 15).map((item) => `| \`${item.file}\` | ${item.total} |`),
    "",
    "## Diretórios",
    "",
    "| Diretório | Ocorrências |",
    "|---|---|",
    ...Object.entries(report.summary.byDirectory).slice(0, 10).map(([dir, count]) => `| \`${dir}\` | ${count} |`),
  ];

  if (!config.ok) {
    lines.push("", "## Configuração inválida", "", ...(config.errors ?? []).map((error) => `- ${error}`));
  }

  writeFileSync(markdownPath, `${lines.join("\n")}\n`, "utf8");

  console.log(`[audit] ${scanned.length} arquivos · ${report.summary.total} ocorrências`);
  for (const rule of RULES) console.log(`[audit] ${rule.id}: ${totals[rule.id]}`);
  console.log(`[audit] config: ${config.ok ? "ok" : "inválida"}`);
  if (!config.ok) for (const error of config.errors ?? []) console.log(`[audit] - ${error}`);
  console.log(`[audit] relatório: ${path.relative(root, outPath)} + ${path.relative(root, markdownPath)}`);

  process.exit(config.ok ? 0 : 2);
}

main();
