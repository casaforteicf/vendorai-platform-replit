-- HOT-AUD-04 (04/12/2026): RLS no storyboard do Render Studio.
--
-- Único acesso em runtime é `routes/arch_render_collab.ts`, já refatorado para
-- `withTenantClient` (GET e PUT). O diagnóstico apenas verifica existência da
-- tabela em catálogo, não lê linhas.
--
-- Tabela pertence a `vendorai_prod`, então a RLS vale para o runtime sem FORCE.

ALTER TABLE public.arq_render_storyboards ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  expressao constant text := 'app_security.is_super_admin() OR tenant_id = app_security.current_tenant_id()';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='arq_render_storyboards' AND policyname='vendorai_tenant_access') THEN
    EXECUTE format('CREATE POLICY vendorai_tenant_access ON public.arq_render_storyboards FOR ALL USING (%s) WITH CHECK (%s)', expressao, expressao);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='arq_render_storyboards' AND policyname='vendorai_tenant_guard') THEN
    EXECUTE format('CREATE POLICY vendorai_tenant_guard ON public.arq_render_storyboards FOR ALL USING (%s) WITH CHECK (%s)', expressao, expressao);
  END IF;
END $$;
