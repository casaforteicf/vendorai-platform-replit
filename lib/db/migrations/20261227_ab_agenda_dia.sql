BEGIN;
SET LOCAL lock_timeout='2s';
ALTER TABLE public.ab_cardapios ADD COLUMN IF NOT EXISTS agenda_dia jsonb;
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name='ab_cardapios' AND column_name='agenda_dia' AND data_type='jsonb') THEN RAISE EXCEPTION 'Tipo inválido em agenda_dia'; END IF;
END $$;
COMMIT;
