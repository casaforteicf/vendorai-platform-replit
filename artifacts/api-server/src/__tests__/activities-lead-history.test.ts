import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { TENANT_A, TENANT_B, TEST_SECRET } from "./helpers/auth.js";

const { mockDbSelect } = vi.hoisted(() => ({
  mockDbSelect: vi.fn(),
}));

vi.mock("@workspace/db", () => ({
  db: {
    select: mockDbSelect,
  },
  activitiesTable: {
    id: "id",
    tenantId: "tenantId",
    leadId: "leadId",
    dealId: "dealId",
    status: "status",
    dataVencimento: "dataVencimento",
    responsavelId: "responsavelId",
    createdAt: "createdAt",
  },
  agendasTable: { id: "id", googleRefreshToken: "googleRefreshToken" },
  leadsTable: { id: "id", nome: "nome", email: "email", tenantId: "tenantId", assignedTo: "assignedTo", excluidoEm: "excluidoEm" },
  tenantsTable: { id: "id", isDemo: "isDemo" },
  dealsTable: { id: "id" },
  pipelineStagesTable: { id: "id" },
  usersTable: { id: "id", permissions: "permissions" },
  dealTenantParticipationsTable: { id: "id" },
  insertActivitySchema: {
    safeParse: () => ({ success: false, error: { message: "not exercised" } }),
  },
  updateActivitySchema: {
    safeParse: () => ({ success: false, error: { message: "not exercised" } }),
  },
}));

vi.mock("../lib/google-calendar.js", () => ({
  createGoogleEvent: vi.fn(),
  updateGoogleEvent: vi.fn(),
  deleteGoogleEvent: vi.fn(),
}));

vi.mock("../routes/spin.js", () => ({
  generateSpinForActivity: vi.fn(),
}));

vi.mock("../services/customer-intelligence-history.js", () => ({
  recordIntelligenceEvent: vi.fn(),
}));

vi.mock("../lib/analyze-intelligence.js", () => ({
  analyzeLeadIntelligence: vi.fn(),
  AnalysisAlreadyInFlightError: class AnalysisAlreadyInFlightError extends Error {},
}));

vi.mock("../services/pipeline-ai-orchestrator.js", () => ({
  evaluatePipelineAI: vi.fn(),
}));

// O histórico compartilhado do lead não deve depender das pastas protegidas
// para este teste de autorização.
vi.mock("../lib/attachment-folder-access.js", () => ({
  requestCanAccessLockedObject: vi.fn(async () => true),
  syncProtectedObjectsForLead: vi.fn(async () => undefined),
}));

// A resolução de etapas consulta o banco dentro do authenticate. Estes testes
// usam mocks sequenciais do db; isolamos apenas essa consulta de autenticação.
vi.mock("../lib/crm-stage-access.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/crm-stage-access.js")>();
  return { ...actual, primeStageAccess: vi.fn(async () => undefined) };
});

import express from "express";
import { authenticate } from "../middlewares/auth.js";
import activitiesRouter from "../routes/activities.js";

const app = express();
app.use(express.json());
app.use("/api", authenticate, activitiesRouter);
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
});

const LEAD_ID = "lead-1";
const OWNER_ID = "seller-owner";
const OTHER_USER_ID = "seller-colega";

function sellerToken(userId: string) {
  return jwt.sign({
    sub: userId,
    email: `${userId}@example.com`,
    platformRole: "tenant_seller",
    tenantId: TENANT_A,
    role: "member",
    userFunction: "vendedor",
  }, TEST_SECRET, { expiresIn: "1h" });
}

const ownerToken = sellerToken(OWNER_ID);
const colleagueToken = sellerToken(OTHER_USER_ID);

const ACTIVITY_FROM_OTHER_USER = {
  id: "activity-from-admin",
  tenantId: TENANT_A,
  leadId: LEAD_ID,
  responsavelId: OTHER_USER_ID,
  titulo: "Fotos do telhado enviadas no cadastro",
  anexoNome: "telhado.jpg",
  anexoUrl: "/objects/tenants/tenant-alpha/uploads/telhado.jpg",
  status: "concluida",
  createdAt: "2026-11-29T12:00:00.000Z",
};

function setupSelectMock(options: { lead?: { id: string; assignedTo: string | null } | null } = {}) {
  mockDbSelect.mockImplementation((selection?: unknown) => {
    if (selection) {
      // A consulta do lead projeta assignedTo; a checagem de negócio do usuário
      // e a subquery de exclusão projetam apenas id.
      const isLeadLookup = typeof selection === "object" && selection !== null && "assignedTo" in selection;
      const limit = vi.fn().mockResolvedValue(
        isLeadLookup
          ? (options.lead === null ? [] : [options.lead ?? { id: LEAD_ID, assignedTo: OWNER_ID }])
          : [],
      );
      const where = vi.fn().mockReturnValue({ limit });
      const from = vi.fn().mockReturnValue({ where });
      return { from };
    }
    // Listagem de atividades.
    const orderBy = vi.fn().mockResolvedValue([ACTIVITY_FROM_OTHER_USER]);
    const where = vi.fn().mockReturnValue({ orderBy });
    const from = vi.fn().mockReturnValue({ where });
    return { from };
  });
}

describe("GET /api/tenants/:tenantId/activities?leadId — histórico compartilhado do lead", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupSelectMock();
  });

  it("entrega ao responsável as atividades/anexos criados por outro usuário", async () => {
    const res = await request(app)
      .get(`/api/tenants/${TENANT_A}/activities?leadId=${LEAD_ID}`)
      .set("Authorization", `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({
      id: ACTIVITY_FROM_OTHER_USER.id,
      responsavelId: OTHER_USER_ID,
      anexoUrl: ACTIVITY_FROM_OTHER_USER.anexoUrl,
    });
  });

  it("bloqueia o histórico de lead de outro vendedor da mesma empresa", async () => {
    const res = await request(app)
      .get(`/api/tenants/${TENANT_A}/activities?leadId=${LEAD_ID}`)
      .set("Authorization", `Bearer ${colleagueToken}`);

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ error: expect.stringContaining("Access denied") });
  });

  it("responde 404 para lead inexistente ou de outro tenant", async () => {
    setupSelectMock({ lead: null });

    const res = await request(app)
      .get(`/api/tenants/${TENANT_A}/activities?leadId=lead-de-outro-tenant`)
      .set("Authorization", `Bearer ${colleagueToken}`);

    expect(res.status).toBe(404);
  });

  it("mantém a agenda sem leadId escopada por responsável", async () => {
    const res = await request(app)
      .get(`/api/tenants/${TENANT_A}/activities`)
      .set("Authorization", `Bearer ${colleagueToken}`);

    expect(res.status).toBe(200);
    // A consulta de lead só existe no caminho com leadId.
    const leadLookups = mockDbSelect.mock.calls.filter(([selection]) => Boolean(selection));
    // 1 subquery de leads excluídos (notExists) e nenhuma consulta de lead por id.
    expect(leadLookups).toHaveLength(1);
  });
});
