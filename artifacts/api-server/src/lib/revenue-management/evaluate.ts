import { forecastPickup, type OccupancySnapshot } from "./forecast.js";
import { recommendRevenue, type RevenueInput } from "./recommendation.js";
import { composeDailyCosts, type CostInputs } from "./costs.js";

export interface EvaluationInput {
 pricing: Omit<RevenueInput,"booked"|"expectedAdditionalAtBase">;
 snapshots: OccupancySnapshot[];
 daysRemaining: number;
 costs: CostInputs;
}
export function evaluateRevenueDay(input:EvaluationInput) {
 const costs=composeDailyCosts(input.costs);
 const forecast=forecastPickup(input.pricing.capacity,input.daysRemaining,input.snapshots);
 if(forecast.status==="insufficient_history") return {status:"insufficient_history" as const,costs,automaticPublication:false};
 const recommendation=recommendRevenue({...input.pricing,booked:forecast.booked,expectedAdditionalAtBase:Math.max(0,forecast.forecast-forecast.booked)});
 return {status:"scenario" as const,costs,forecast,recommendation,automaticPublication:false};
}
