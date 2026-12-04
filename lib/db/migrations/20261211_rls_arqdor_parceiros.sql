-- HOT-AUD-04 (04/12/2026): RLS no Market de parceiros (lotes).
--
-- Acessos de runtime em `routes/arqdor_partner_lots.ts` passaram a usar
-- `withTenantClient`; o repositório de convites só é exercitado por testes.
-- As tabelas pertencem a `vendorai_prod`, então a RLS vale para
-- `vendorai_app_login` sem FORCE.

ALTER TABLE public.arqdor_partner_developments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arqdor_partner_lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arqdor_partner_lot_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arqdor_partner_lot_invites ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tabela text;
  expressao constant text := 'app_security.is_super_admin() OR tenant_id = app_security.current_tenant_id()';
BEGIN
  FOREACH tabela IN ARRAY ARRAY[
    'arqdor_partner_developments','arqdor_partner_lots',
    'arqdor_partner_lot_revisions','arqdor_partner_lot_invites'
  ]
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tabela AND policyname='vendorai_tenant_access') THEN
      EXECUTE format('CREATE POLICY vendorai_tenant_access ON public.%I FOR ALL USING (%s) WITH CHECK (%s)', tabela, expressao, expressao);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tabela AND policyname='vendorai_tenant_guard') THEN
      EXECUTE format('CREATE POLICY vendorai_tenant_guard ON public.%I FOR ALL USING (%s) WITH CHECK (%s)', tabela, expressao, expressao);
    END IF;
  END LOOP;
END $$;
