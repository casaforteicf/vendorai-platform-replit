-- HOT-AUD-04 (07/12/2026): RLS nas relações de participantes do CRM e nos
-- eventos de objeção — fecha as 20 tabelas abertas do lote.
--
-- Acessos refatorados:
--   * `routes/crm_deal_participants.ts`: 9 transações e os selects avulsos de
--     `crm_deal_people`/`crm_deal_companies` passam por `withTenantTx`;
--   * `jobs/objectionsExtraction.ts`: leitura/escrita de eventos, agregados e
--     recálculo de métricas em transação com contexto;
--   * `lib/closer-winning-response-memory.ts`: leitura com contexto.
--
-- As três tabelas pertencem a `vendorai_prod`, então a RLS vale para o runtime
-- sem FORCE.

ALTER TABLE public.crm_deal_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_deal_companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_objection_events ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tabela text;
  expressao constant text := 'app_security.is_super_admin() OR tenant_id = app_security.current_tenant_id()';
BEGIN
  FOREACH tabela IN ARRAY ARRAY['crm_deal_people','crm_deal_companies','sales_objection_events']
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tabela AND policyname='vendorai_tenant_access') THEN
      EXECUTE format('CREATE POLICY vendorai_tenant_access ON public.%I FOR ALL USING (%s) WITH CHECK (%s)', tabela, expressao, expressao);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tabela AND policyname='vendorai_tenant_guard') THEN
      EXECUTE format('CREATE POLICY vendorai_tenant_guard ON public.%I FOR ALL USING (%s) WITH CHECK (%s)', tabela, expressao, expressao);
    END IF;
  END LOOP;
END $$;
