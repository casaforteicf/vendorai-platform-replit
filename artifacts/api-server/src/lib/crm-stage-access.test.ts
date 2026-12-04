import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildStageLeadScopeCondition, stageAccessGrants } from "./crm-stage-access.js";

function fakeReq(overrides: Record<string, unknown> = {}) {
  return {
    user: { sub: "user-1", tenantId: "tenant-1", userFunction: "outro" },
    ...overrides,
  } as never;
}

const leadsLike = { tenantId: "tenant_id", assignedTo: "assigned_to", id: "id" };
const dealsLike = { tenantId: "tenant_id", assignedTo: "assigned_to", leadId: "lead_id" };

describe("crm-stage-access — condição de visibilidade por etapa", () => {
  it("não gera filtro extra quando a função não tem etapas liberadas", () => {
    expect(buildStageLeadScopeCondition(fakeReq(), leadsLike)).toBeNull();
    expect(
      buildStageLeadScopeCondition(fakeReq({ crmStageAccess: { tenantId: "tenant-1", functionId: "fn", grants: [] } }), dealsLike),
    ).toBeNull();
  });

  it("gera um exists em work_cards quando há etapas liberadas", () => {
    const condition = buildStageLeadScopeCondition(
      fakeReq({
        crmStageAccess: {
          tenantId: "tenant-1",
          functionId: "fn",
          grants: [
            { pipeline: "suporte", stageKey: "chamado_cliente" },
            { pipeline: "execucao", stageKey: "projeto" },
          ],
        },
      }),
      dealsLike,
    );

    expect(condition).not.toBeNull();
    const chunks = (condition as unknown as { queryChunks: unknown[] }).queryChunks;
    expect(Array.isArray(chunks)).toBe(true);
    expect(chunks.length).toBeGreaterThan(0);
    // Uma condição por (pipeline, etapa) liberada + o exists em work_cards.
    expect(chunks.length).toBeGreaterThanOrEqual(4);
  });

  it("combina as etapas com OU (nunca E) — um card só está em uma etapa", () => {
    // Regressão real: com `and(...)` nas etapas liberadas nenhum card satisfaz
    // duas etapas ao mesmo tempo e a listagem volta vazia.
    const source = readFileSync(new URL("./crm-stage-access.ts", import.meta.url), "utf8");
    expect(source).not.toContain("and(...stageConditions)");
    expect(source.match(/or\(\.\.\.grants\.map\(/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

  it("expõe as etapas liberadas da request", () => {
    const grants = [{ pipeline: "suporte", stageKey: "chamado_cliente" }];
    const req = fakeReq({ crmStageAccess: { tenantId: "tenant-1", functionId: "fn", grants } });
    expect(stageAccessGrants(req)).toEqual(grants);
    expect(stageAccessGrants(fakeReq())).toEqual([]);
  });
});
