-- HOT-AUD-04 (04/12/2026): RLS nos limites de vídeo do tenant.
--
-- A tabela pertence ao próprio runtime (`vendorai_app_login`) em produção, por
-- isso FORCE. O único acesso (`services/vendorai-media-engine.ts`) passou a
-- usar `withTenantClient`, senão o SELECT voltaria vazio e os limites do tenant
-- seriam silenciosamente ignorados (fallback para os padrões).

ALTER TABLE public.tenant_video_generation_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_video_generation_limits FORCE ROW LEVEL SECURITY;

DO $$
DECLARE
  expressao constant text := 'app_security.is_super_admin() OR tenant_id = app_security.current_tenant_id()';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='tenant_video_generation_limits' AND policyname='vendorai_tenant_access') THEN
    EXECUTE format('CREATE POLICY vendorai_tenant_access ON public.tenant_video_generation_limits FOR ALL USING (%s) WITH CHECK (%s)', expressao, expressao);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='tenant_video_generation_limits' AND policyname='vendorai_tenant_guard') THEN
    EXECUTE format('CREATE POLICY vendorai_tenant_guard ON public.tenant_video_generation_limits FOR ALL USING (%s) WITH CHECK (%s)', expressao, expressao);
  END IF;
END $$;
