import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(),
  verifyToken: vi.fn(),
  uploadUrl: vi.fn(),
  normalizePath: vi.fn(),
}));

// Use the real lead-access helper; replace only persistence, JWT and storage.
vi.mock("@workspace/db", () => ({
  pool: { query: vi.fn() },
  db: { select: () => ({ from: () => ({ where: () => ({ limit: mocks.lookup }) }) }) },
  leadsTable: { id: "id", tenantId: "tenant_id", assignedTo: "assigned_to", representativeFunctionId: "representative_function_id" },
  tenantUserFunctionsTable: { id: "id", tenantId: "tenant_id", linkedTenantId: "linked_tenant_id", kind: "kind" },
}));

vi.mock("../lib/jwt.js", () => ({ verifyToken: mocks.verifyToken }));
vi.mock("../lib/attachment-folder-access.js", () => ({ requestCanAccessLockedObject: vi.fn() }));
vi.mock("../lib/objectStorage", () => {
  class ObjectNotFoundError extends Error {}
  class StorageConfigurationError extends Error {}
  class ObjectStorageService {
    getObjectEntityUploadURL = mocks.uploadUrl;
    normalizeObjectEntityPath = mocks.normalizePath;
  }
  return { ObjectStorageService, ObjectNotFoundError, StorageConfigurationError, inspectStorageConfiguration: vi.fn() };
});

import storageRouter from "../routes/storage.js";

const app = express();
app.use(express.json());
app.use("/api", storageRouter);

const lead = {
  id: "lead-1",
  tenantId: "tenant-a",
  assignedTo: "user-outro",
  representativeFunctionId: null,
};
const payload = { name: "orcamento.pdf", size: 1024, contentType: "application/pdf", leadId: lead.id };
const upload = () => request(app)
  .post("/api/storage/uploads/request-url")
  .set("Authorization", "Bearer token-edi")
  .send(payload);

describe("CRM — pré-checagem de upload de anexos", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.verifyToken.mockReturnValue({ sub: "user-edi", tenantId: "tenant-a", platformRole: "member" });
    mocks.lookup.mockResolvedValue([lead]);
    mocks.uploadUrl.mockResolvedValue("https://storage.example/upload");
    mocks.normalizePath.mockReturnValue("/objects/tenants/tenant-a/uploads/uuid");
  });

  it("permite anexar orçamento mesmo se o cadastro do lead estiver com outro responsável do mesmo tenant", async () => {
    const res = await upload();
    expect(res.status).toBe(200);
    expect(mocks.uploadUrl).toHaveBeenCalledWith("tenant-a");
    expect(res.body.objectPath).toBe("/objects/tenants/tenant-a/uploads/uuid");
  });

  it("permite ao próprio responsável anexar orçamento", async () => {
    mocks.lookup.mockResolvedValue([{ ...lead, assignedTo: "user-edi" }]);
    expect((await upload()).status).toBe(200);
  });

  it("nega outro tenant sem vínculo antes de gerar a URL de upload", async () => {
    mocks.lookup.mockResolvedValueOnce([{ ...lead, tenantId: "tenant-b" }]).mockResolvedValueOnce([]);
    const res = await upload();
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("LEAD_OTHER_TENANT");
    expect(mocks.uploadUrl).not.toHaveBeenCalled();
  });

  it("nega lead inexistente antes de gerar a URL de upload", async () => {
    mocks.lookup.mockResolvedValueOnce([]);
    const res = await upload();
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("LEAD_NOT_FOUND");
    expect(mocks.uploadUrl).not.toHaveBeenCalled();
  });

  it("nega usuário não autenticado antes de consultar o lead", async () => {
    const res = await request(app).post("/api/storage/uploads/request-url").send(payload);
    expect(res.status).toBe(401);
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.uploadUrl).not.toHaveBeenCalled();
  });
});
