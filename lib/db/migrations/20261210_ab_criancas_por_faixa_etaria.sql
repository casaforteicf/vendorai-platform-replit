-- Classificação etária da ocupação e da previsão por serviço.
-- Aditiva e idempotente: preserva os totais históricos de crianças.

ALTER TABLE ab_ocupacao_diaria ADD COLUMN IF NOT EXISTS criancas_0_6 integer;
ALTER TABLE ab_ocupacao_diaria ADD COLUMN IF NOT EXISTS criancas_7_12 integer;

ALTER TABLE ab_briffing_previsoes ADD COLUMN IF NOT EXISTS adultos_previstos integer;
ALTER TABLE ab_briffing_previsoes ADD COLUMN IF NOT EXISTS criancas_0_6_previstas integer;
ALTER TABLE ab_briffing_previsoes ADD COLUMN IF NOT EXISTS criancas_7_12_previstas integer;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ab_ocupacao_diaria_criancas_faixa_check') THEN
    ALTER TABLE ab_ocupacao_diaria
      ADD CONSTRAINT ab_ocupacao_diaria_criancas_faixa_check
      CHECK (
        (criancas_0_6 IS NULL OR criancas_0_6 >= 0)
        AND (criancas_7_12 IS NULL OR criancas_7_12 >= 0)
        AND (
          (criancas_0_6 IS NULL AND criancas_7_12 IS NULL)
          OR criancas = COALESCE(criancas_0_6, 0) + COALESCE(criancas_7_12, 0)
        )
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ab_briffing_composicao_check') THEN
    ALTER TABLE ab_briffing_previsoes
      ADD CONSTRAINT ab_briffing_composicao_check
      CHECK (
        (adultos_previstos IS NULL OR adultos_previstos >= 0)
        AND (criancas_0_6_previstas IS NULL OR criancas_0_6_previstas >= 0)
        AND (criancas_7_12_previstas IS NULL OR criancas_7_12_previstas >= 0)
        AND (
          adultos_previstos IS NULL
          OR adultos_previstos + COALESCE(criancas_0_6_previstas, 0) + COALESCE(criancas_7_12_previstas, 0) = ocupacao
        )
      );
  END IF;
END $$;
