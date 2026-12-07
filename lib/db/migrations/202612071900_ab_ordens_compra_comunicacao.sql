-- AB-35 (2026-12-07): separa o ESTADO DA ORDEM do ESTADO DA COMUNICAÇÃO.
--
-- "Aprovar" e "pendente de entrega" são mudanças internas de status: não
-- enviam nada ao fornecedor. Até aqui a tela dizia isso em texto, mas o dado
-- não existia — quem olhava a ordem via só o status e supunha que o fornecedor
-- tinha sido avisado.
--
-- Aditiva e idempotente. Quando a integração de despacho existir, ela preenche
-- canal, hora e recibo; sem integração, tudo fica 'nao_enviada' e a tela mostra
-- "registro interno — não enviado".

ALTER TABLE ab_ordens_compra
  ADD COLUMN IF NOT EXISTS comunicacao_status text NOT NULL DEFAULT 'nao_enviada',
  ADD COLUMN IF NOT EXISTS comunicacao_em timestamptz,
  ADD COLUMN IF NOT EXISTS comunicacao_canal text,
  ADD COLUMN IF NOT EXISTS comunicacao_recibo text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ab_ordens_compra_comunicacao_check'
       AND conrelid = 'ab_ordens_compra'::regclass
  ) THEN
    ALTER TABLE ab_ordens_compra ADD CONSTRAINT ab_ordens_compra_comunicacao_check
      CHECK (comunicacao_status IN ('nao_enviada', 'enviada', 'confirmada', 'falha'));
  END IF;
END $$;
