-- HOT-AUD-04 (04/12/2026): RLS efetiva na colaboração do Render Studio e no
-- copiloto Arqdor.
--
-- Estas três tabelas eram as únicas do grupo piloto acessadas por código que já
-- passou a fixar `app.tenant_id` (helper `withTenantClient`). As demais tabelas
-- do lote continuam sem RLS até a refatoração dos acessos (ver HOT-AUD-04).
--
-- As tabelas pertencem a `vendorai_prod` (não ao runtime), então a RLS vale
-- para `vendorai_app_login` sem FORCE.

ALTER TABLE public.arq_render_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arq_copilot_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arq_copilot_messages ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tabela text;
  expressao constant text := 'app_security.is_super_admin() OR tenant_id = app_security.current_tenant_id()';
BEGIN
  FOREACH tabela IN ARRAY ARRAY['arq_render_comments','arq_copilot_sessions','arq_copilot_messages']
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tabela AND policyname='vendorai_tenant_access') THEN
      EXECUTE format('CREATE POLICY vendorai_tenant_access ON public.%I FOR ALL USING (%s) WITH CHECK (%s)', tabela, expressao, expressao);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tabela AND policyname='vendorai_tenant_guard') THEN
      EXECUTE format('CREATE POLICY vendorai_tenant_guard ON public.%I FOR ALL USING (%s) WITH CHECK (%s)', tabela, expressao, expressao);
    END IF;
  END LOOP;
END $$;
