-- HOT-AUD-04 (04/12/2026): RLS nas memberships do workspace Arqdor.
--
-- Estas duas tabelas pertencem ao próprio runtime em produção
-- (`vendorai_app_login`), então ENABLE ROW LEVEL SECURITY sozinho não basta:
-- o dono continua lendo tudo. Por isso FORCE, com o contexto fixado pelo
-- helper `withTenantTx` em `routes/arqdor_workspace_members.ts` e nas duas
-- consultas de `routes/arch.ts` (snapshot e member-conditional).

ALTER TABLE public.arqdor_workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arqdor_workspace_member_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arqdor_workspace_members FORCE ROW LEVEL SECURITY;
ALTER TABLE public.arqdor_workspace_member_audit FORCE ROW LEVEL SECURITY;

DO $$
DECLARE
  tabela text;
  expressao constant text := 'app_security.is_super_admin() OR tenant_id = app_security.current_tenant_id()';
BEGIN
  FOREACH tabela IN ARRAY ARRAY['arqdor_workspace_members','arqdor_workspace_member_audit']
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tabela AND policyname='vendorai_tenant_access') THEN
      EXECUTE format('CREATE POLICY vendorai_tenant_access ON public.%I FOR ALL USING (%s) WITH CHECK (%s)', tabela, expressao, expressao);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tabela AND policyname='vendorai_tenant_guard') THEN
      EXECUTE format('CREATE POLICY vendorai_tenant_guard ON public.%I FOR ALL USING (%s) WITH CHECK (%s)', tabela, expressao, expressao);
    END IF;
  END LOOP;
END $$;
