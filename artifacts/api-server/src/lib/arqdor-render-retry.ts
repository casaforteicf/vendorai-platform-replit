/**
 * P1 — auditoria Arqdor 03/12/2026 (ARQ-019/021).
 * Decisão pura de retry/falha da fila de render, testável sem banco/provedor.
 */
export interface RenderFailureDecision {
  action: "retry" | "fail";
  errorCode: "render_retry" | "render_failed" | "render_attempts_exhausted";
}

export function normalizeRenderResolution(value: unknown): "2k" | "4k" {
  return value === "2k" ? "2k" : "4k";
}

export function normalizeRenderAspectRatio(value: unknown): "16:9" | "3:2" {
  return value === "3:2" ? "3:2" : "16:9";
}

export function maxRenderAttempts(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number.parseInt(env["ARQDOR_RENDER_MAX_ATTEMPTS"] ?? "3", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 3;
}

/** Tentativas já consumidas >= limite → falha terminal; senão, reenfileira. */
export function decideRenderFailure(attempts: number, maxAttempts: number): RenderFailureDecision {
  const safeAttempts = Number.isFinite(attempts) ? Math.max(0, Math.trunc(attempts)) : 0;
  const safeMax = Number.isFinite(maxAttempts) && maxAttempts > 0 ? Math.trunc(maxAttempts) : 3;
  if (safeAttempts >= safeMax) {
    return { action: "fail", errorCode: "render_attempts_exhausted" };
  }
  return { action: "retry", errorCode: "render_retry" };
}

/** Na reivindicação, uma linha que estourou o limite não deve executar de novo. */
export function claimedJobExceededAttempts(attempts: number, maxAttempts: number): boolean {
  const safeAttempts = Number.isFinite(attempts) ? Math.max(0, Math.trunc(attempts)) : 0;
  const safeMax = Number.isFinite(maxAttempts) && maxAttempts > 0 ? Math.trunc(maxAttempts) : 3;
  return safeAttempts > safeMax;
}
