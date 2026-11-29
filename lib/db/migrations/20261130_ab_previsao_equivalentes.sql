-- Nullable to preserve legacy forecasts; NULL means use the headcount.
ALTER TABLE ab_briffing_previsoes ADD COLUMN IF NOT EXISTS adultos_equivalentes numeric(12,3);
ALTER TABLE ab_briffing_previsoes DROP CONSTRAINT IF EXISTS ab_briffing_equivalentes_check;
ALTER TABLE ab_briffing_previsoes ADD CONSTRAINT ab_briffing_equivalentes_check
  CHECK (adultos_equivalentes IS NULL OR (adultos_equivalentes >= 0 AND adultos_equivalentes <= ocupacao));
