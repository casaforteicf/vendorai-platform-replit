-- AB-OCUPACAO (2026-12-03): visitantes por dia e rastreio da origem do lançamento.
--
-- O motor de demanda já aceitava `visitantes`, mas só havia um parâmetro global
-- (`demanda.visitantes_padrao`). Visitante de evento não é o mesmo número todo
-- dia; agora o valor pode ser informado por data. A coluna é nullable: ausência
-- continua significando "não informado" (o parâmetro global só é fallback).
--
-- `origem` distingue lançamento manual de importação; `atualizado_por` registra
-- autoria. Migration aditiva e idempotente — nada é apagado.

ALTER TABLE ab_ocupacao_diaria ADD COLUMN IF NOT EXISTS visitantes integer;
ALTER TABLE ab_ocupacao_diaria ADD COLUMN IF NOT EXISTS origem text NOT NULL DEFAULT 'manual';
ALTER TABLE ab_ocupacao_diaria ADD COLUMN IF NOT EXISTS atualizado_por text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ab_ocupacao_diaria_visitantes_check'
       AND conrelid = 'ab_ocupacao_diaria'::regclass
  ) THEN
    ALTER TABLE ab_ocupacao_diaria ADD CONSTRAINT ab_ocupacao_diaria_visitantes_check
      CHECK (visitantes IS NULL OR visitantes >= 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ab_ocupacao_diaria_origem_check'
       AND conrelid = 'ab_ocupacao_diaria'::regclass
  ) THEN
    ALTER TABLE ab_ocupacao_diaria ADD CONSTRAINT ab_ocupacao_diaria_origem_check
      CHECK (origem IN ('manual', 'importacao', 'integracao'));
  END IF;
END $$;
