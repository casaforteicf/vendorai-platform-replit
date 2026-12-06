-- HOT-AUD-04 (06/12/2026): RLS nas trilhas de auditoria do Arqdor.
--
-- Acessos refatorados para contexto de tenant:
--   * `routes/arch.ts`: leitura de write-audit e as duas substituições de
--     coleção (transaction via withTenantTx);
--   * `routes/arch_spec_objects.ts`: CTE que atualiza o objeto e grava
--     `arch_spec_object_change_audit`, e a leitura do histórico;
--   * `lib/arqdor-recovery-transaction.ts`: restauração de conceito.
--
-- As três tabelas pertencem a `vendorai_prod`, então a RLS vale para o runtime
-- sem FORCE.

ALTER TABLE public.arq_project_write_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arch_spec_object_change_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arch_concept_restore_audit ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tabela text;
  expressao constant text := 'app_security.is_super_admin() OR tenant_id = app_security.current_tenant_id()';
BEGIN
  FOREACH tabela IN ARRAY ARRAY['arq_project_write_audit','arch_spec_object_change_audit','arch_concept_restore_audit']
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tabela AND policyname='vendorai_tenant_access') THEN
      EXECUTE format('CREATE POLICY vendorai_tenant_access ON public.%I FOR ALL USING (%s) WITH CHECK (%s)', tabela, expressao, expressao);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tabela AND policyname='vendorai_tenant_guard') THEN
      EXECUTE format('CREATE POLICY vendorai_tenant_guard ON public.%I FOR ALL USING (%s) WITH CHECK (%s)', tabela, expressao, expressao);
    END IF;
  END LOOP;
END $$;
