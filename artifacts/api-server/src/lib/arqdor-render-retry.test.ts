import { describe, expect, it } from "vitest";
import {
  claimedJobExceededAttempts,
  decideRenderFailure,
  maxRenderAttempts,
  normalizeRenderAspectRatio,
  normalizeRenderResolution,
} from "./arqdor-render-retry";

describe("render queue retry policy", () => {
  it("retries until the attempt limit and then fails terminally", () => {
    expect(decideRenderFailure(1, 3)).toEqual({ action: "retry", errorCode: "render_retry" });
    expect(decideRenderFailure(2, 3)).toEqual({ action: "retry", errorCode: "render_retry" });
    expect(decideRenderFailure(3, 3)).toEqual({ action: "fail", errorCode: "render_attempts_exhausted" });
    expect(decideRenderFailure(9, 3)).toEqual({ action: "fail", errorCode: "render_attempts_exhausted" });
  });

  it("guards against invalid attempt values", () => {
    expect(decideRenderFailure(Number.NaN, 0)).toEqual({ action: "retry", errorCode: "render_retry" });
    expect(maxRenderAttempts({})).toBe(3);
    expect(maxRenderAttempts({ ARQDOR_RENDER_MAX_ATTEMPTS: "5" })).toBe(5);
    expect(maxRenderAttempts({ ARQDOR_RENDER_MAX_ATTEMPTS: "0" })).toBe(3);
  });

  it("does not execute a job that already exceeded the limit when claimed", () => {
    expect(claimedJobExceededAttempts(3, 3)).toBe(false);
    expect(claimedJobExceededAttempts(4, 3)).toBe(true);
  });

  it("normalizes requested render parameters", () => {
    expect(normalizeRenderResolution("2k")).toBe("2k");
    expect(normalizeRenderResolution("4k")).toBe("4k");
    expect(normalizeRenderResolution(undefined)).toBe("4k");
    expect(normalizeRenderAspectRatio("3:2")).toBe("3:2");
    expect(normalizeRenderAspectRatio(undefined)).toBe("16:9");
  });
});
