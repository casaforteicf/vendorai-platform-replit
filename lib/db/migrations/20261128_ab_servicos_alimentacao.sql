-- Expand meal services without rewriting existing records.
BEGIN;
DO $$
DECLARE
  target text;
  existing record;
  targets text[] := ARRAY['ab_cardapios','ab_cardapio_modelos','ab_cardapio_grade','ab_briffing_previsoes'];
BEGIN
  FOREACH target IN ARRAY targets LOOP
    IF to_regclass(format('%I.%I','public',target)) IS NULL THEN
      RAISE EXCEPTION 'Required table missing: %', target;
    END IF;
    FOR existing IN
      SELECT c.conname FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attname='servico'
      WHERE c.conrelid=to_regclass(format('%I.%I','public',target))
        AND c.contype='c' AND c.conkey=ARRAY[a.attnum]
        AND pg_get_constraintdef(c.oid) LIKE '%cafe_manha%'
        AND pg_get_constraintdef(c.oid) LIKE '%almoco%'
        AND pg_get_constraintdef(c.oid) LIKE '%jantar%'
    LOOP
      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I',target,existing.conname);
    END LOOP;
    EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (servico IN (%L,%L,%L,%L,%L,%L,%L,%L))',target,
      CASE WHEN target='ab_briffing_previsoes' THEN 'ab_briffing_previsoes_servico_check' ELSE target || '_servico_valido' END,
      'cafe_manha','lanche_manha','almoco','lanche_tarde','jantar','refeitorio','evento','outro');
  END LOOP;
END $$;
COMMIT;
