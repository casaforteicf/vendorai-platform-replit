/**
 * ARQ-005 — teto diário opcional de custo de render por tenant.
 * Sem ARQDOR_RENDER_DAILY_BUDGET_USD (ou <= 0) o guard fica desligado.
 */
export function renderDailyBudgetUsd(env: NodeJS.ProcessEnv = process.env): number | null {
  const parsed = Number(env["ARQDOR_RENDER_DAILY_BUDGET_USD"]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function dailyBudgetExceeded(spendUsd: number, limitUsd: number | null): boolean {
  if (limitUsd == null || limitUsd <= 0) return false;
  const spend = Number.isFinite(spendUsd) ? spendUsd : 0;
  return spend >= limitUsd;
}
