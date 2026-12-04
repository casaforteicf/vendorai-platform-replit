import { describe, expect, it } from "vitest";
import { describeRenderDimensions, estimateArchRenderCostUsd } from "./arqdor-render-cost";

describe("Arqdor render cost and dimensions", () => {
  it("estimates per motor and resolution", () => {
    expect(estimateArchRenderCostUsd("gpt-image-1", "2k", {})).toBeCloseTo(0.25, 6);
    expect(estimateArchRenderCostUsd("gpt-image-1", "4k", {})).toBeCloseTo(0.3125, 6);
    expect(estimateArchRenderCostUsd("gemini-3.1-flash-image", "2k", {})).toBeCloseTo(0.039, 6);
    expect(estimateArchRenderCostUsd("motor-desconhecido", "2k", {})).toBeCloseTo(0.25, 6);
    expect(estimateArchRenderCostUsd("gpt-image-1", "4k", { ARQDOR_RENDER_COST_USD: "0.10" }))
      .toBeCloseTo(0.125, 6);
  });

  it("marks upscale only when the final file exceeds native output", () => {
    expect(describeRenderDimensions({ nativeWidth: 1536, nativeHeight: 1024, finalWidth: 3840, finalHeight: 2160 }))
      .toEqual({ nativeWidth: 1536, nativeHeight: 1024, finalWidth: 3840, finalHeight: 2160, upscaled: true });
    expect(describeRenderDimensions({ nativeWidth: 3840, nativeHeight: 2160, finalWidth: 3840, finalHeight: 2160 }))
      .toEqual({ nativeWidth: 3840, nativeHeight: 2160, finalWidth: 3840, finalHeight: 2160, upscaled: false });
  });

  it("never infers upscale without native metadata", () => {
    expect(describeRenderDimensions({ nativeWidth: 0, nativeHeight: 0, finalWidth: 3840, finalHeight: 2160 }).upscaled)
      .toBe(false);
  });
});
