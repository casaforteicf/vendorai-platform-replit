import { describe, expect, it } from "vitest";
import { toolNeedsApproval, uniqueReads, restoreResults } from "./vendi-mission-supervisor.js";
import { listVendiTools } from "./vendi-tool-registry.js";

describe("Vendi orchestration policy", () => {
  it("requires approval for high-risk tools under standard policy", () => {
    expect(toolNeedsApproval("low", "standard")).toBe(false);
    expect(toolNeedsApproval("medium", "standard")).toBe(false);
    expect(toolNeedsApproval("high", "standard")).toBe(true);
  });

  it("blocks mutations under read-only policy", () => {
    expect(toolNeedsApproval("low", "read_only")).toBe(false);
    expect(toolNeedsApproval("medium", "read_only")).toBe(true);
    expect(toolNeedsApproval("high", "read_only")).toBe(true);
  });

  it("registers unique executable capabilities across core domains", () => {
    const tools = listVendiTools();
    const ids = tools.map((tool) => tool.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("crm.leads.list");
    expect(ids).toContain("marketing.ads.overview");
    expect(ids).toContain("prospector.search_companies");
    expect(ids).toContain("prospector.search_construction_signals");
    expect(ids).toContain("prospector.autonomous_cycle");
    expect(ids).toContain("prospector.sources_catalog");
    expect(ids).toContain("prospector.sources_health");
    expect(ids).toContain("prospector.source_performance");
    expect(ids).toContain("prospector.autonomous_preview");
    expect(ids).toContain("prospector.revenue_scout");
    expect(ids).toContain("agents.dispatch");
    expect(ids).toContain("web.discover");
    expect(ids).toContain("agenda.appointments.list");
    expect(ids).toContain("finance.integrations.health");
    expect(ids).toContain("proposals.auto_quote");
    expect(ids).toContain("works.list");
    expect(ids).toContain("purchasing.request.create");
    expect(ids).toContain("arqdor.projects.list");
    expect(ids).toContain("customer_intelligence.relationship_events");
    expect(ids).toContain("customer_intelligence.list");
    expect(ids).toContain("media.assets.list");
    expect(ids).toContain("omnichannel.send");
  });
});

describe("Continuidade do supervisor", () => {
  const step = { toolId: "crm.leads.list", input: { page: 1, limit: 10 }, reason: "consultar" };
  const next = { ...step, input: { page: 2, limit: 10 } };
  const action = { ...step, toolId: "omnichannel.send" };
  const event = { type: "tool_result", status: "executed", toolId: step.toolId, input: step.input,
    output: { ok: true, stepIndex: 0, data: ["registro"] } };
  it("conserva páginas diferentes e elimina leituras repetidas mesmo com chaves reordenadas", () => {
    expect(uniqueReads([step, next, { ...step, input: { limit: 10, page: 1 } }])).toEqual([step, next]);
    expect(uniqueReads([step, next], [step])).toEqual([next]);
  });
  it("preserva ações e leituras após mutações", () => {
    expect(uniqueReads([step, action, action, step])).toHaveLength(4);
  });
  it("restaura uma única evidência por etapa concluída", () => {
    expect([...restoreResults([step], [event, event]).values()]).toEqual([event.output]);
    expect(restoreResults([next], [event]).size).toBe(0);
    expect(restoreResults([action], [event]).size).toBe(0);
    expect(restoreResults([step], [{ ...event, status: "failed" }]).size).toBe(0);
  });
});
