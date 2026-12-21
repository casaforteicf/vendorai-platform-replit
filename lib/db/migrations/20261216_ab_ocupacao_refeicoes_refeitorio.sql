-- 20261216_ab_ocupacao_refeicoes_refeitorio.sql
-- Refeições servidas no refeitório diurno, independentes do número de funcionários.
-- Aditiva e idempotente.

ALTER TABLE ab_ocupacao_diaria ADD COLUMN IF NOT EXISTS refeicoes_refeitorio integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ab_ocupacao_diaria_refeicoes_refeitorio_check'
      AND conrelid = 'ab_ocupacao_diaria'::regclass
  ) THEN
    ALTER TABLE ab_ocupacao_diaria ADD CONSTRAINT ab_ocupacao_diaria_refeicoes_refeitorio_check
      CHECK (refeicoes_refeitorio IS NULL OR refeicoes_refeitorio >= 0);
  END IF;
END $$;
