-- P1 — auditoria Arqdor 03/12/2026 (ARQ-004/005/006/019/022).
-- Fila durável de render: a linha de arch_ai_renders passa a carregar a
-- solicitação, o lease (já existente), tentativas e o resultado real.
ALTER TABLE arch_ai_renders
  ADD COLUMN IF NOT EXISTS requested_resolution   varchar(10),
  ADD COLUMN IF NOT EXISTS requested_aspect_ratio varchar(10),
  ADD COLUMN IF NOT EXISTS native_width           integer,
  ADD COLUMN IF NOT EXISTS native_height          integer,
  ADD COLUMN IF NOT EXISTS final_width            integer,
  ADD COLUMN IF NOT EXISTS final_height           integer,
  ADD COLUMN IF NOT EXISTS upscaled               boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cost_actual_usd        numeric(12, 6),
  ADD COLUMN IF NOT EXISTS error_code             varchar(60),
  ADD COLUMN IF NOT EXISTS queued_at              timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS started_at             timestamptz,
  ADD COLUMN IF NOT EXISTS finished_at            timestamptz;

-- Consulta da fila: só linhas pendentes/em execução, por idade.
CREATE INDEX IF NOT EXISTS arch_ai_renders_queue_idx
  ON arch_ai_renders (status, created_at)
  WHERE status IN ('queued', 'processando');

COMMENT ON COLUMN arch_ai_renders.native_width  IS 'Largura devolvida pelo provedor antes de qualquer upscale.';
COMMENT ON COLUMN arch_ai_renders.final_width   IS 'Largura do arquivo final entregue ao cliente.';
COMMENT ON COLUMN arch_ai_renders.upscaled      IS 'true quando o arquivo final foi ampliado além da saída nativa do provedor.';
COMMENT ON COLUMN arch_ai_renders.cost_actual_usd IS 'Custo cobrado pelo provedor, quando disponível; NULL = não medido.';
