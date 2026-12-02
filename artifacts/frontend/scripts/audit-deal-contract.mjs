#!/usr/bin/env node
/**
 * Guarda de contrato do pipeline — Fase 0 do lote CRM-PIPELINE-CONFIABILIDADE.
 *
 * Regra: nenhuma tela decide transição de etapa. Movimentação de negócio passa
 * pelo comando único `POST /api/deals/:id/move` (o servidor decide entre mover,
 * retomar e transferir). Um `PATCH /api/deals/:id` com `etapa`/`relationshipStage`
 * é exatamente a assinatura dos incidentes INVALID_TENANT_STAGE (#3927) e
 * "lead não entra na pipeline" (#3932).
 *
 * Roda no `pretest` do frontend e no gate de deploy.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SRC = join(ROOT, "src");
const EXT = /\.(ts|tsx)$/;

const violations = [];

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === "node_modules" || entry === "dist") continue;
      walk(full);
      continue;
    }
    if (!EXT.test(entry)) continue;
    inspect(full);
  }
}

function inspect(file) {
  const text = readFileSync(file, "utf8");
  if (!text.includes("api/deals")) return;
  const lines = text.split("\n");
  let index = -1;
  while ((index = text.indexOf("api/deals", index + 1)) !== -1) {
    const windowStart = Math.max(0, index - 500);
    const window = text.slice(windowStart, index + 700);
    const patch = /method:\s*["']PATCH["']/.test(window);
    const stageField = /\betapa\s*:/.test(window) || /\brelationshipStage\s*:/.test(window);
    if (!patch || !stageField) continue;
    const line = text.slice(0, index).split("\n").length;
    violations.push(`${relative(ROOT, file)}:${line} — PATCH /api/deals com etapa/relationshipStage`);
    void lines;
  }
}

walk(SRC);

if (violations.length > 0) {
  console.error("\n✗ Contrato de movimentação violado:\n");
  for (const violation of violations) console.error(`  ${violation}`);
  console.error("\nUse POST /api/deals/:id/move { targetStage | targetPipeline | relationshipStage }.");
  console.error("O servidor decide entre mover, retomar e transferir.\n");
  process.exit(1);
}

console.log("✓ Contrato de movimentação ok: nenhum PATCH de etapa em /api/deals.");
