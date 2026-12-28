BEGIN;
SET LOCAL lock_timeout = '2s';
ALTER TABLE public.ab_cardapio_matriz_itens ADD COLUMN IF NOT EXISTS grupo_exibicao text;
COMMIT;
