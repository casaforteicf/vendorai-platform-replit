-- HOT-AUD-04 (07/12/2026): RLS em dependências de fase, execuções de evento de
-- pipeline e recomendações de expansão.
--
-- Acessos refatorados para contexto de tenant:
--   * `lib/proposal-accepted.ts` (materialização de dependências de fase);
--   * `services/pipeline-stage-events.ts` (claim, retry e markRun);
--   * `services/tenantExpansionScout.ts` (histórico, updates e insert).
--
-- As três tabelas pertencem a `vendorai_prod`, então a RLS vale para o runtime
-- sem FORCE.

ALTER TABLE public.obra_etapa_fase_dependencias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pipeline_stage_event_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_expansion_recommendations ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tabela text;
  expressao constant text := 'app_security.is_super_admin() OR tenant_id = app_security.current_tenant_id()';
BEGIN
  FOREACH tabela IN ARRAY ARRAY['obra_etapa_fase_dependencias','pipeline_stage_event_runs','tenant_expansion_recommendations']
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tabela AND policyname='vendorai_tenant_access') THEN
      EXECUTE format('CREATE POLICY vendorai_tenant_access ON public.%I FOR ALL USING (%s) WITH CHECK (%s)', tabela, expressao, expressao);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tabela AND policyname='vendorai_tenant_guard') THEN
      EXECUTE format('CREATE POLICY vendorai_tenant_guard ON public.%I FOR ALL USING (%s) WITH CHECK (%s)', tabela, expressao, expressao);
    END IF;
  END LOOP;
END $$;
