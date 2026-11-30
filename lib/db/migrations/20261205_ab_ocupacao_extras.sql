-- AB-OCUPACAO-EXTRAS (2026-12-05): day use, passantes e jantar extra.
--
-- A ocupação do hotel é a base; esses campos somam pessoas que consomem
-- apenas um serviço:
--   day_use       -> entra no almoço;
--   passantes     -> entra no almoço e no jantar;
--   jantar_extra  -> entra só no jantar.
-- Nulos significam "não informado" (não viram zero) e a geração de briefing
-- trata como zero apenas para o cálculo, registrando a origem.
--
-- Aditiva e idempotente.

ALTER TABLE ab_ocupacao_diaria ADD COLUMN IF NOT EXISTS day_use integer;
ALTER TABLE ab_ocupacao_diaria ADD COLUMN IF NOT EXISTS passantes integer;
ALTER TABLE ab_ocupacao_diaria ADD COLUMN IF NOT EXISTS jantar_extra integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ab_ocupacao_diaria_extras_check'
      AND conrelid = 'ab_ocupacao_diaria'::regclass
  ) THEN
    ALTER TABLE ab_ocupacao_diaria ADD CONSTRAINT ab_ocupacao_diaria_extras_check
      CHECK (
        (day_use IS NULL OR day_use >= 0)
        AND (passantes IS NULL OR passantes >= 0)
        AND (jantar_extra IS NULL OR jantar_extra >= 0)
      );
  END IF;
END $$;
