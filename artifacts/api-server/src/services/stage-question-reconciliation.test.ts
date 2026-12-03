import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const returning = vi.fn();
  const where = vi.fn(() => ({ returning }));
  const set = vi.fn(() => ({ where }));
  const update = vi.fn(() => ({ set }));
  const eq = vi.fn((...args: unknown[]) => ({ eq: args }));
  const ne = vi.fn((...args: unknown[]) => ({ ne: args }));
  return { returning, where, set, update, eq, ne };
});

vi.mock("drizzle-orm", () => ({
  and: (...args: unknown[]) => ({ and: args }),
  eq: mocks.eq,
  ne: mocks.ne,
}));

vi.mock("@workspace/db", () => ({
  db: { update: mocks.update },
  leadStageDynamicQuestionsTable: {
    id: "id",
    tenantId: "tenant_id",
    leadId: "lead_id",
    dealId: "deal_id",
    status: "status",
    stageKey: "stage_key",
    updatedAt: "updated_at",
  },
}));

import { discardStalePendingStageQuestions } from "./stage-question-reconciliation";

const input = {
  tenantId: "t1",
  leadId: "l1",
  dealId: "d1",
  currentStageKey: "negociacao",
};

describe("discardStalePendingStageQuestions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.where.mockReturnValue({ returning: mocks.returning });
    mocks.set.mockReturnValue({ where: mocks.where });
    mocks.update.mockReturnValue({ set: mocks.set });
  });

  it("arquiva perguntas pendentes de outras etapas sem apagar o histórico", async () => {
    mocks.returning.mockResolvedValue([{ id: "q1" }, { id: "q2" }]);

    const count = await discardStalePendingStageQuestions(input);

    expect(count).toBe(2);
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.set).toHaveBeenCalledWith(expect.objectContaining({ status: "descartada", updatedAt: expect.any(Date) }));
    expect(mocks.eq).toHaveBeenCalledWith("status", "pendente");
    expect(mocks.ne).toHaveBeenCalledWith("stage_key", "negociacao");
  });

  it("é idempotente: sem linhas pendentes devolve 0", async () => {
    mocks.returning.mockResolvedValue([]);
    expect(await discardStalePendingStageQuestions(input)).toBe(0);
  });

  it("não toca no banco quando o negócio não tem dealId", async () => {
    expect(await discardStalePendingStageQuestions({ ...input, dealId: null })).toBe(0);
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
