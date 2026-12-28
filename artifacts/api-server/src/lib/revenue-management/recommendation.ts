/** Pure, recommendation-only RMS baseline. Monetary inputs in BRL cents. */
export interface RevenueInput {
  capacity: number;
  booked: number;
  expectedAdditionalAtBase: number;
  baseRate: number;
  minRate: number;
  maxRate: number;
  currentRate: number;
  maxChangeFraction: number;
  incrementalCost: number;
  channelFeeFraction: number;
  elasticity: number;
  targetOccupancy: number;
  marketingFraction: number;
}
export function recommendRevenue(x: RevenueInput) {
  for (const [key, value] of Object.entries(x)) {
    if (!Number.isFinite(value) || value < 0) throw new Error("Invalid RMS input: " + key);
  }
  if (!Number.isInteger(x.capacity) || !Number.isInteger(x.booked) ||
      x.capacity < 1 || x.booked > x.capacity || x.baseRate <= 0 ||
      x.currentRate <= 0 || x.minRate > x.maxRate || x.channelFeeFraction >= 1 ||
      x.targetOccupancy > 1 || x.marketingFraction > 1 || x.maxChangeFraction > 1)
    throw new Error("Invalid RMS constraints");
  const floor = Math.ceil(x.incrementalCost / (1 - x.channelFeeFraction));
  const low = Math.max(1, floor, x.minRate, Math.ceil(x.currentRate * (1 - x.maxChangeFraction)));
  const high = Math.floor(Math.min(x.maxRate, x.currentRate * (1 + x.maxChangeFraction)));
  if (low > high) return { status: "blocked" as const, reason: "No feasible tariff", floor };
  const remaining = x.capacity - x.booked;
  if (!remaining) return { status: "blocked" as const, reason: "Sold out", floor };
  const evaluate = (rate: number) => {
    const demand = Math.min(remaining, x.expectedAdditionalAtBase * Math.pow(rate / x.baseRate, -x.elasticity));
    const unitContribution = rate * (1 - x.channelFeeFraction) - x.incrementalCost;
    return { rate, demand, unitContribution, contribution: demand * unitContribution };
  };
  let best = evaluate(Math.min(high, Math.max(low, x.currentRate)));
  for (let i = 0; i <= 200; i++) {
    const candidate = evaluate(Math.round(low + (high - low) * i / 200));
    if (candidate.contribution > best.contribution) best = candidate;
  }
  const forecast = x.booked + best.demand;
  const gap = Math.max(0, Math.ceil(x.capacity * x.targetOccupancy - forecast));
  const maxCac = Math.floor(Math.max(0, best.unitContribution) * x.marketingFraction);
  return { status: "recommendation" as const, floor, rate: best.rate, forecast,
    expectedAdditionalContribution: Math.round(best.contribution),
    gap, maxCacPerRoomNight: maxCac, indicativeMarketingBudget: gap * maxCac,
    model: "scenario-baseline-v1", automaticPublication: false };
}
