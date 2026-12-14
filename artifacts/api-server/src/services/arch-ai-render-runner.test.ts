import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

vi.mock("@workspace/db", () => ({ pool: { query: vi.fn() } }));
vi.mock("../routes/arch.js", () => ({ generateArchRenderImage: vi.fn() }));

import { generateArchRenderImage } from "../routes/arch.js";
import {
  COMPLETE_AI_RENDER_SQL,
  FAIL_AI_RENDER_SQL,
  REQUEUE_AI_RENDER_SQL,
  runAiRenderJobOnce,
  type AiRenderQueryResult,
} from "./arch-ai-render-runner";

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as any;
const generate = generateArchRenderImage as unknown as Mock<typeof generateArchRenderImage>;

function queuedJob(overrides: Record<string, unknown> = {}) {
  return {
    id: "render-1",
    tenant_id: "tenant-1",
    job_attempts: 1,
    job_input: { pipeline: "ai-render", prompt: "sala clara", outputResolution: "2k" },
    requested_resolution: "2k",
    requested_aspect_ratio: "3:2",
    original_image_url: null,
    prompt: "sala clara",
    ...overrides,
  };
}

function fakeQuery(responses: AiRenderQueryResult[]) {
  const queue = [...responses];
  return vi.fn<(sql: string, params?: unknown[]) => Promise<AiRenderQueryResult>>(async () => queue.shift() ?? { rows: [], rowCount: 0 });
}

const generated = {
  imageUrl: "/api/storage/objects/render.png",
  motor: "gemini-3.1-flash-image",
  nativeWidth: 1536,
  nativeHeight: 1024,
  finalWidth: 2304,
  finalHeight: 1536,
  upscaled: true,
  costEstimateUsd: "0.048750",
};

describe("durable AI render queue worker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns idle when there is no claimable job", async () => {
    const query = fakeQuery([{ rows: [], rowCount: 0 }]);
    await expect(runAiRenderJobOnce({ logger, query, generate })).resolves.toBe("idle");
    expect(generate).not.toHaveBeenCalled();
  });

  it("claims, generates with persisted parameters and completes", async () => {
    const query = fakeQuery([
      { rows: [queuedJob()], rowCount: 1 },
      { rows: [], rowCount: 1 },
    ]);
    generate.mockResolvedValueOnce(generated);

    await expect(runAiRenderJobOnce({ logger, query, generate })).resolves.toBe("completed");
    expect(generate).toHaveBeenCalledWith(expect.objectContaining({
      tid: "tenant-1",
      renderId: "render-1",
      outputResolution: "2k",
      aspectRatio: "3:2",
    }));
    expect(query.mock.calls[1]![0]).toBe(COMPLETE_AI_RENDER_SQL);
  });

  it("reports lease_lost when the fenced update affects no row", async () => {
    const query = fakeQuery([
      { rows: [queuedJob()], rowCount: 1 },
      { rows: [], rowCount: 0 },
    ]);
    generate.mockResolvedValueOnce(generated);

    await expect(runAiRenderJobOnce({ logger, query, generate })).resolves.toBe("lease_lost");
  });

  it("requeues a failure while attempts remain", async () => {
    const query = fakeQuery([
      { rows: [queuedJob({ job_attempts: 1 })], rowCount: 1 },
      { rows: [], rowCount: 1 },
    ]);
    generate.mockRejectedValueOnce(new Error("429 provider"));

    await expect(runAiRenderJobOnce({ logger, query, generate })).resolves.toBe("retried");
    expect(query.mock.calls[1]![0]).toBe(REQUEUE_AI_RENDER_SQL);
    expect(query.mock.calls[1]![1]).toEqual(expect.arrayContaining(["429 provider", "render_retry"]));
  });

  it("fails terminally at the attempt limit", async () => {
    const query = fakeQuery([
      { rows: [queuedJob({ job_attempts: 3 })], rowCount: 1 },
      { rows: [], rowCount: 1 },
    ]);
    generate.mockRejectedValueOnce(new Error("timeout"));

    await expect(runAiRenderJobOnce({ logger, query, generate })).resolves.toBe("failed");
    expect(query.mock.calls[1]![0]).toBe(FAIL_AI_RENDER_SQL);
    expect(query.mock.calls[1]![1]).toEqual(expect.arrayContaining(["render_attempts_exhausted"]));
  });

  it("blocks a tenant that already reached the daily render budget", async () => {
    vi.stubEnv("ARQDOR_RENDER_DAILY_BUDGET_USD", "5");
    const query = fakeQuery([
      { rows: [queuedJob()], rowCount: 1 },
      { rows: [{ spend: "6.10" }], rowCount: 1 },
      { rows: [], rowCount: 1 },
    ]);

    await expect(runAiRenderJobOnce({ logger, query, generate })).resolves.toBe("failed");
    expect(generate).not.toHaveBeenCalled();
    expect(query.mock.calls[2]![0]).toBe(FAIL_AI_RENDER_SQL);
    expect(query.mock.calls[2]![1]).toEqual(expect.arrayContaining(["render_budget_exceeded"]));
  });

  it("does not call the provider when the claimed job already exceeded the limit", async () => {
    const query = fakeQuery([
      { rows: [queuedJob({ job_attempts: 4 })], rowCount: 1 },
      { rows: [], rowCount: 1 },
    ]);

    await expect(runAiRenderJobOnce({ logger, query, generate })).resolves.toBe("failed");
    expect(generate).not.toHaveBeenCalled();
    expect(query.mock.calls[1]![0]).toBe(FAIL_AI_RENDER_SQL);
  });
});
