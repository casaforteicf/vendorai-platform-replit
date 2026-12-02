import { describe, expect, it } from "vitest";
import { decideLeadWriteAccess, type LeadForWrite } from "./lead-access.js";

const lead: LeadForWrite = {
  id: "lead-1",
  tenantId: "tenant-a",
  assignedTo: "user-dono",
  representativeFunctionId: null,
};

describe("decideLeadWriteAccess — carteira do CRM", () => {
  it("super_admin escreve em qualquer lead", async () => {
    const decision = await decideLeadWriteAccess(
      { user: { platformRole: "super_admin", tenantId: "outro" } },
      lead,
    );
    expect(decision.ok).toBe(true);
  });

  it("tenant_admin do mesmo tenant escreve em lead de outro responsável", async () => {
    const decision = await decideLeadWriteAccess(
      { user: { platformRole: "tenant_admin", tenantId: "tenant-a", sub: "user-admin" } },
      lead,
    );
    expect(decision.ok).toBe(true);
  });

  it("userFunction administrador do mesmo tenant escreve em lead de outro responsável", async () => {
    const decision = await decideLeadWriteAccess(
      { user: { platformRole: "member", userFunction: "administrador", tenantId: "tenant-a", sub: "user-admin" } },
      lead,
    );
    expect(decision.ok).toBe(true);
  });

  it("usuário comum só escreve no próprio lead", async () => {
    const outro = await decideLeadWriteAccess(
      { user: { platformRole: "member", userFunction: "representante_comercial", tenantId: "tenant-a", sub: "user-x" } },
      lead,
    );
    expect(outro.ok).toBe(false);
    if (!outro.ok) {
      expect(outro.code).toBe("LEAD_OUTSIDE_WALLET");
      expect(outro.status).toBe(403);
      expect(outro.message).toMatch(/outro responsável/i);
    }

    const dono = await decideLeadWriteAccess(
      { user: { platformRole: "member", userFunction: "representante_comercial", tenantId: "tenant-a", sub: "user-dono" } },
      lead,
    );
    expect(dono.ok).toBe(true);
  });
});
