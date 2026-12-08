-- AB-36 (2026-12-08): insumo de compra do item comprado de fornecedor.
--
-- O AB-35 separou o item comprado do prato com ficha. Faltava o elo com o
-- catálogo `insumos`: sem ele o sistema sabe QUE comprar (porção × pax), mas
-- não sabe QUANTO custa. `insumo_id` liga o item ao insumo do catálogo, cujo
-- `preco_unitario` alimenta o custo estimado do serviço.
--
-- Regras:
--   * insumo só existe em item comprado (CHECK), como a ficha;
--   * sem FK dura, mesmo padrão do ficha_id — o catálogo pode ser ajustado
--     depois e a API valida o tenant no vínculo;
--   * aditiva e idempotente.

ALTER TABLE ab_cardapio_matriz_itens
  ADD COLUMN IF NOT EXISTS insumo_id text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ab_cardapio_matriz_itens_comprado_insumo_check'
       AND conrelid = 'ab_cardapio_matriz_itens'::regclass
  ) THEN
    ALTER TABLE ab_cardapio_matriz_itens ADD CONSTRAINT ab_cardapio_matriz_itens_comprado_insumo_check
      CHECK (comprado OR insumo_id IS NULL);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS ab_cardapio_matriz_itens_insumo_idx
  ON ab_cardapio_matriz_itens (tenant_id, insumo_id);
