import { describe, expect, it, vi } from "vitest";

// O caminho cross-tenant consulta o vínculo de empresa representante; nos
// testes ele devolve "sem vínculo" sem tocar banco.
vi.mock("@workspace/db", () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }) },
  leadsTable: { id: "id", tenantId: "tenant_id", assignedTo: "assigned_to", representativeFunctionId: "representative_function_id" },
  tenantUserFunctionsTable: { id: "id", tenantId: "tenant_id", linkedTenantId: "linked_tenant_id", kind: "kind", leadAssignmentEnabled: "lead_assignment_enabled", permissions: "permissions", representativeUserIds: "representative_user_ids" },
}));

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

describe("decideLeadWriteAccess — escopo de anexos (colaborativo no tenant)", () => {
  const lead: LeadForWrite = {
    id: "lead-2",
    tenantId: "tenant-a",
    assignedTo: "user-dono",
    representativeFunctionId: null,
  };

  it("qualquer usuário do tenant anexa em lead de outro responsável", async () => {
    const decision = await decideLeadWriteAccess(
      { user: { platformRole: "member", userFunction: "representante_comercial", tenantId: "tenant-a", sub: "user-x" } },
      lead,
      { scope: "attachments" },
    );
    expect(decision.ok).toBe(true);
  });

  it("edição do lead continua restrita à carteira", async () => {
    const decision = await decideLeadWriteAccess(
      { user: { platformRole: "member", userFunction: "representante_comercial", tenantId: "tenant-a", sub: "user-x" } },
      lead,
      { scope: "lead" },
    );
    expect(decision.ok).toBe(false);
    if (!decision.ok) expect(decision.code).toBe("LEAD_OUTSIDE_WALLET");
  });

  it("leitura do detalhe é colaborativa no tenant", async () => {
    const { decideLeadReadAccess } = await import("./lead-access.js");
    const decision = await decideLeadReadAccess(
      { user: { platformRole: "member", userFunction: "outro", tenantId: "tenant-a", sub: "user-x" } },
      lead,
    );
    expect(decision.ok).toBe(true);
  });

  it("anexo em lead de outra empresa continua bloqueado", async () => {
    const decision = await decideLeadWriteAccess(
      { user: { platformRole: "member", tenantId: "tenant-b", sub: "user-y" } },
      lead,
      { scope: "attachments" },
    );
    expect(decision.ok).toBe(false);
    if (!decision.ok) expect(decision.code).toBe("LEAD_OTHER_TENANT");
  });
});
