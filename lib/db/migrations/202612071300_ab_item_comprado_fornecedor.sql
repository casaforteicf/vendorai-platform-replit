-- AB-COMPRADO (2026-12-07): item comprado pronto de fornecedor na matriz.
--
-- Contexto: a matriz semanal mistura dois tipos de item. A maioria é
-- PRODUZIDA na cozinha e por isso precisa de ficha técnica. Outra parte chega
-- pronta do fornecedor — chips, coxinha, pão de queijo industrializado, bolinha
-- de queijo, mini pastel — e por definição NÃO tem ficha de produção.
--
-- Até aqui todo item sem ficha era tratado como pendência: o cardápio do dia
-- abria com uma lista de "Sem ficha vinculada" em itens que nunca terão ficha,
-- e o operador não tinha como registrar a realidade.
--
-- `comprado` classifica o item:
--   * continua no quantitativo do dia (porção por hóspede) para dimensionar a
--     COMPRA;
--   * fica fora do briefing de produção (não há o que produzir);
--   * não exige ficha técnica e não aparece como pendência de vínculo;
--   * é exclusivo com `ficha_id` — o mesmo item não é produzido e comprado.
--
-- Regras: aditiva, idempotente, nada é apagado.

ALTER TABLE ab_cardapio_matriz_itens
  ADD COLUMN IF NOT EXISTS comprado boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ab_cardapio_matriz_itens_comprado_ficha_check'
       AND conrelid = 'ab_cardapio_matriz_itens'::regclass
  ) THEN
    ALTER TABLE ab_cardapio_matriz_itens ADD CONSTRAINT ab_cardapio_matriz_itens_comprado_ficha_check
      CHECK (NOT comprado OR ficha_id IS NULL);
  END IF;
END $$;
