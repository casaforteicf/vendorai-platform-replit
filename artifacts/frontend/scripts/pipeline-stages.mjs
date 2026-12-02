#!/usr/bin/env node
/**
 * Gera `src/lib/pipelineStages.generated.ts` a partir da fonte única do backend
 * (`artifacts/api-server/src/lib/pipeline-stages.json`).
 *
 *   node scripts/pipeline-stages.mjs --write   # atualiza o arquivo gerado
 *   node scripts/pipeline-stages.mjs --check   # falha se estiver dessincronizado
 *
 * O `--check` roda no `pretest` do frontend: mudar a fonte sem regerar quebra o build.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SOURCE = join(ROOT, "..", "api-server", "src", "lib", "pipeline-stages.json");
const TARGET = join(ROOT, "src", "lib", "pipelineStages.generated.ts");

const catalog = JSON.parse(readFileSync(SOURCE, "utf8"));

const asConstArray = (values) => `[${values.map((value) => JSON.stringify(value)).join(", ")}] as const`;

function render() {
  const pipelines = Object.entries(catalog.pipelines)
    .map(([pipeline, definition]) => {
      const stages = definition.stages
        .map((stage) => `    { key: ${JSON.stringify(stage.key)}, label: ${JSON.stringify(stage.label)} },`)
        .join("\n");
      return `  ${pipeline}: [\n${stages}\n  ],`;
    })
    .join("\n");

  const partner = catalog.pipelines.parceiros.stages
    .map((stage) => `  [${JSON.stringify(stage.key)}, ${JSON.stringify(stage.label)}],`)
    .join("\n");

  const warming = catalog.pipelines.aquecimento.stages;

  return `// GERADO por scripts/pipeline-stages.mjs a partir de
// artifacts/api-server/src/lib/pipeline-stages.json — NÃO EDITAR À MÃO.
// Rode \`pnpm run generate:pipeline-stages\` dentro de artifacts/frontend.

export type PipelineStage = { readonly key: string; readonly label: string };

export const PIPELINE_STAGES: Record<string, readonly PipelineStage[]> = {
${pipelines}
};

export const COMMERCIAL_STAGE_ORDER = ${asConstArray(catalog.pipelines.comercial.order)};

export const PARTNER_STAGES: ReadonlyArray<readonly [string, string]> = [
${partner}
];

export const WARMING_STAGE_LABELS = {
  lead: ${JSON.stringify(warming.find((stage) => stage.key === "aquecimento_lead")?.label ?? "Leads em aquecimento")},
  cliente: ${JSON.stringify(warming.find((stage) => stage.key === "aquecimento_cliente")?.label ?? "Clientes em aquecimento")},
  nao_lead: ${JSON.stringify(warming.find((stage) => stage.key === "aquecimento_nao_lead")?.label ?? "Não Leads")},
} as const;

export const SENTINEL_STAGES = ${asConstArray(catalog.sentinels)};

const SENTINEL_SET: ReadonlySet<string> = new Set(SENTINEL_STAGES);

/** Estados internos (histórico/transferência) não são etapas configuráveis. */
export function isSentinelStage(stage: string | null | undefined): boolean {
  return Boolean(stage) && SENTINEL_SET.has(String(stage));
}
`;
}

const content = render();
const mode = process.argv.includes("--write") ? "write" : "check";

if (mode === "write") {
  writeFileSync(TARGET, content);
  console.log("✓ pipelineStages.generated.ts atualizado");
  process.exit(0);
}

if (!existsSync(TARGET) || readFileSync(TARGET, "utf8") !== content) {
  console.error("\n✗ pipelineStages.generated.ts está dessincronizado da fonte única (pipeline-stages.json).");
  console.error("  Rode: pnpm --filter @workspace/frontend run generate:pipeline-stages\n");
  process.exit(1);
}

console.log("✓ pipelineStages.generated.ts sincronizado com a fonte única.");
