import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// Contrato do lote VENDI-PROD-CRM: leitura de CRM por tenant e listagem de
// tenants segura sob RLS. Se alguém reintroduzir escrita, contagem cross-tenant
// (que a RLS zera) ou o endpoint de homologacao no summary, o teste quebra.

const api = readFileSync(new URL("./browser_agent_mcp.ts", import.meta.url), "utf8");
const mcp = readFileSync(new URL("../../../cloudflare-mcp/src/index.ts", import.meta.url), "utf8");
const schema = readFileSync(new URL("../../../../lib/db/src/schema/activities.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../../../../lib/db/migrations/202612031300_activities_tenant_status_due_idx.sql", import.meta.url), "utf8");

function block(startMarker: string, endMarker: string) {
  const start = api.indexOf(startMarker);
  expect(start).toBeGreaterThan(-1);
  const end = api.indexOf(endMarker, start);
  expect(end).toBeGreaterThan(start);
  return api.slice(start, end);
}

describe("Vendi CRM — contrato de leitura em producao", () => {
  it("exige o token interno em /internal/browser-mcp", () => {
    expect(api).toContain('router.use("/internal/browser-mcp", (req, res, next) => {');
    expect(api).toContain("if (!authorized(req))");
  });

  it("briefing resolve o tenant e nao escreve", () => {
    const briefing = block('router.post("/internal/browser-mcp/crm-briefing"', 'router.get("/internal/browser-mcp/tenants"');
    expect(briefing).toContain("resolveTenantId");
    expect(briefing).toContain("eq(leadsTable.tenantId, tenantId)");
    expect(briefing).toContain("eq(activitiesTable.tenantId, tenantId)");
    expect(briefing).not.toMatch(/\binsert\(|\bupdate\(|\bdelete\(/);
  });

  it("listagem de tenants nao conta leads/atividades (RLS exige tenant)", () => {
    const tenants = block('router.get("/internal/browser-mcp/tenants"', 'router.get("/internal/browser-mcp/status"');
    expect(tenants).not.toContain("from leads l");
    expect(tenants).not.toContain("from activities a");
    expect(tenants).toContain("from(tenantsTable)");
  });

  it("MCP expoe as tools e usa producao no summary", () => {
    expect(mcp).toContain('"vendi_crm_briefing"');
    expect(mcp).toContain('"vendi_tenants"');
    expect(mcp).toContain('"/internal/browser-mcp/crm-briefing"');
    const summary = mcp.slice(mcp.indexOf('"vendi_crm_summary"'), mcp.indexOf('"vendi_crm_briefing"'));
    expect(summary).not.toContain("VENDI_HOMOLOG_API_BASE");
    expect(mcp).toContain("https://api.appvendorai.com/api");
  });

  it("indice de atividades por tenant/status/vencimento existe no schema e na migration", () => {
    expect(schema).toContain("activities_tenant_status_due_idx");
    expect(migration).toContain("CREATE INDEX IF NOT EXISTS activities_tenant_status_due_idx");
  });
});
