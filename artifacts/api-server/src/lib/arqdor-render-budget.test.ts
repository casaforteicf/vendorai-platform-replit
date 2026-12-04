import { describe, expect, it } from "vitest";
import { dailyBudgetExceeded, renderDailyBudgetUsd } from "./arqdor-render-budget";

describe("render daily budget guard", () => {
  it("is disabled by default and for invalid values", () => {
    expect(renderDailyBudgetUsd({})).toBeNull();
    expect(renderDailyBudgetUsd({ ARQDOR_RENDER_DAILY_BUDGET_USD: "0" })).toBeNull();
    expect(renderDailyBudgetUsd({ ARQDOR_RENDER_DAILY_BUDGET_USD: "abc" })).toBeNull();
    expect(renderDailyBudgetUsd({ ARQDOR_RENDER_DAILY_BUDGET_USD: "-5" })).toBeNull();
  });

  it("reads a positive limit", () => {
    expect(renderDailyBudgetUsd({ ARQDOR_RENDER_DAILY_BUDGET_USD: "2.50" })).toBe(2.5);
  });

  it("blocks only when spend reaches the configured limit", () => {
    expect(dailyBudgetExceeded(0, null)).toBe(false);
    expect(dailyBudgetExceeded(0, 5)).toBe(false);
    expect(dailyBudgetExceeded(4.99, 5)).toBe(false);
    expect(dailyBudgetExceeded(5, 5)).toBe(true);
    expect(dailyBudgetExceeded(6, 5)).toBe(true);
    expect(dailyBudgetExceeded(Number.NaN, 5)).toBe(false);
  });
});
