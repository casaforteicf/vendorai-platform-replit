-- RASCUNHO — NÃO É MIGRATION AINDA.
-- Não copiar para lib/db/migrations antes de refatorar os acessos sem contexto
-- (ver docs/entregas/HOT-AUD-04-v2026.12.04-rls-readiness.md).
--
-- Efeito: liga RLS e cria as policies canônicas nas 20 tabelas que hoje estão
-- abertas para o runtime `vendorai_app_login`. Sem a refatoração, consultas que
-- filtram `tenant_id` mas não fazem set_config('app.tenant_id') passam a
-- devolver zero linhas (falha silenciosa).

DO $$
DECLARE
  tabela text;
  expressao constant text := 'app_security.is_super_admin() OR tenant_id = app_security.current_tenant_id()';
BEGIN
  FOREACH tabela IN ARRAY ARRAY[
    'arch_concept_restore_audit','arch_spec_object_change_audit','arq_copilot_messages',
    'arq_copilot_sessions','arq_project_write_audit','arq_render_comments',
    'arq_render_storyboards','arqdor_partner_developments','arqdor_partner_lot_invites',
    'arqdor_partner_lot_revisions','arqdor_partner_lots','arqdor_workspace_member_audit',
    'arqdor_workspace_members','crm_deal_companies','crm_deal_people',
    'obra_etapa_fase_dependencias','pipeline_stage_event_runs','sales_objection_events',
    'tenant_expansion_recommendations','tenant_video_generation_limits'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tabela);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tabela AND policyname='vendorai_tenant_access') THEN
      EXECUTE format('CREATE POLICY vendorai_tenant_access ON public.%I FOR ALL USING (%s) WITH CHECK (%s)', tabela, expressao, expressao);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tabela AND policyname='vendorai_tenant_guard') THEN
      EXECUTE format('CREATE POLICY vendorai_tenant_guard ON public.%I FOR ALL USING (%s) WITH CHECK (%s)', tabela, expressao, expressao);
    END IF;
  END LOOP;
END $$;
