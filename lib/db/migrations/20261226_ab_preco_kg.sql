-- Preserva onze dígitos inteiros e permite registrar centavos por kg em R$/g.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '45s';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public'
    AND table_name='insumos' AND column_name='preco_unitario' AND numeric_precision=15 AND numeric_scale=4) THEN
    ALTER TABLE public.insumos ALTER COLUMN preco_unitario TYPE numeric(16,5);
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public'
    AND table_name='insumos' AND column_name='preco_unitario' AND numeric_scale>=5 AND numeric_precision-numeric_scale>=11) THEN
    RAISE EXCEPTION 'Verifique a precisão atual de insumos.preco_unitario';
  END IF;
END $$;
ALTER TABLE public.insumos ADD COLUMN IF NOT EXISTS ab_kg_referencia numeric(12,6);
COMMIT;
