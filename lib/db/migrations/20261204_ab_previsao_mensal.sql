-- AB-PREVISAO-MENSAL (2026-12-04): previsão de hóspedes separada da presença real.
--
-- O hotel informa o total previsto do mês; o sistema distribui por dia e usa
-- essa previsão para briefing, cardápio e compras. A presença real continua nos
-- campos adultos/criancas/uh e NUNCA é sobrescrita pela previsão.
--
-- Aditiva e idempotente.

ALTER TABLE ab_ocupacao_diaria ADD COLUMN IF NOT EXISTS previsao_adultos integer;
ALTER TABLE ab_ocupacao_diaria ADD COLUMN IF NOT EXISTS previsao_criancas integer;
ALTER TABLE ab_ocupacao_diaria ADD COLUMN IF NOT EXISTS previsao_uh integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ab_ocupacao_diaria_previsao_check'
      AND conrelid = 'ab_ocupacao_diaria'::regclass
  ) THEN
    ALTER TABLE ab_ocupacao_diaria ADD CONSTRAINT ab_ocupacao_diaria_previsao_check
      CHECK (
        (previsao_adultos IS NULL OR previsao_adultos >= 0)
        AND (previsao_criancas IS NULL OR previsao_criancas >= 0)
        AND (previsao_uh IS NULL OR previsao_uh >= 0)
      );
  END IF;
END $$;
