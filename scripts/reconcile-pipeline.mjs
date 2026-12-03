#!/usr/bin/env node
/**
 * Reconciliação da pipeline (lote CRM-PIPELINE-CONFIABILIDADE — Fase 4).
 *
 * SOMENTE LEITURA. Roda um retrato dos desvios que geram os incidentes
 * recorrentes: cards presos em Aquecimento, duplicatas de retomada, negócios
 * órfãos e etapas de relacionamento desconhecidas.
 *
 * Uso:
 *   DATABASE_URL=postgres://... node scripts/reconcile-pipeline.mjs
 *   DATABASE_URL=... node scripts/reconcile-pipeline.mjs --json
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import pg from "pg";

const HERE = dirname(fileURLToPath(import.meta.url));
const CATALOG = resolve(HERE, "../artifacts/api-server/src/lib/pipeline-stages.json");

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("Defina DATABASE_URL (somente leitura).");
  process.exit(2);
}

const catalog = JSON.parse(readFileSync(CATALOG, "utf8"));
const knownRelationshipStages = new Set([
  ...catalog.pipelines.aquecimento.stages.map((stage) => stage.key),
  ...catalog.pipelines.parceiros.stages.map((stage) => stage.key),
  ...catalog.sentinels,
]);

const CHECKS = [
  {
    id: "aquecimento_parado",
    title: "Cards em Aquecimento sem movimentação há 30+ dias",
    sql: `
      select tenant_id, count(*)::int as total
      from deals
      where etapa = 'em_aquecimento'
        and coalesce(relationship_stage, '') <> 'aquecimento_retomado'
        and coalesce(updated_at, created_at) < now() - interval '30 days'
      group by tenant_id
      order by total desc
      limit 20`,
  },
  {
    id: "retomada_duplicada",
    title: "Leads com mais de um processo '— Retomada' aberto",
    sql: `
      select tenant_id, lead_id, count(*)::int as total
      from deals
      where titulo like '%— Retomada'
        and archived_at is null
        and etapa not in ('ganho', 'perdido', 'entregue', 'cancelado')
      group by tenant_id, lead_id
      having count(*) > 1
      order by total desc
      limit 20`,
  },
  {
    id: "deal_sem_lead",
    title: "Negócios com lead inexistente",
    sql: `
      select d.tenant_id, count(*)::int as total
      from deals d
      left join leads l on l.id = d.lead_id
      where d.lead_id is not null and l.id is null
      group by d.tenant_id
      order by total desc
      limit 20`,
  },
  {
    id: "relacionamento_desconhecido",
    title: "Etapas de relacionamento fora do catálogo",
    sql: `
      select relationship_stage, count(*)::int as total
      from deals
      where relationship_stage is not null
      group by relationship_stage
      order by total desc`,
  },
];

const client = new pg.Client({ connectionString: databaseUrl, ssl: process.env.DATABASE_SSL === "false" ? false : { rejectUnauthorized: false } });

const report = [];
try {
  await client.connect();
  for (const check of CHECKS) {
    const { rows } = await client.query(check.sql);
    let data = rows;
    if (check.id === "relacionamento_desconhecido") {
      data = rows.filter((row) => !knownRelationshipStages.has(row.relationship_stage));
    }
    report.push({ id: check.id, title: check.title, rows: data });
  }
} finally {
  await client.end().catch(() => {});
}

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ generatedAt: new Date().toISOString(), report }, null, 2));
  process.exit(0);
}

console.log(`Reconciliação da pipeline — ${new Date().toISOString()}\n`);
for (const section of report) {
  console.log(`## ${section.title}`);
  if (section.rows.length === 0) {
    console.log("  ok (nada encontrado)\n");
    continue;
  }
  for (const row of section.rows) console.log(`  ${JSON.stringify(row)}`);
  console.log("");
}
console.log("Somente leitura: nenhuma alteração foi feita.");
