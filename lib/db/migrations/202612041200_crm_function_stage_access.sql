-- CRM-ACESSO-ETAPAS (2026-12-04)
--
-- Libera, por função do tenant, um conjunto de (pipeline, etapa) onde a função
-- enxerga e trabalha TODOS os leads/cards daquela etapa — além dos leads
-- atribuídos a ela. Sem linha = comportamento atual (só atribuídos).
--
-- Decisão de produto: a liberação é explícita (admin marca etapa por etapa).
-- NÃO derivamos visibilidade de pipeline_stages.responsaveis_funcoes, que
-- continua definindo apenas quem pode ser responsável pela etapa.

CREATE TABLE IF NOT EXISTS crm_function_stage_access (
  id          text PRIMARY KEY,
  tenant_id   text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  function_id text NOT NULL REFERENCES tenant_user_functions(id) ON DELETE CASCADE,
  pipeline    text NOT NULL,
  stage_key   text NOT NULL,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS crm_function_stage_access_uq
  ON crm_function_stage_access (tenant_id, function_id, pipeline, stage_key);

CREATE INDEX IF NOT EXISTS crm_function_stage_access_stage_idx
  ON crm_function_stage_access (tenant_id, pipeline, stage_key);

-- Defense in depth: mesmo isolamento RLS das demais tabelas do CRM.
ALTER TABLE crm_function_stage_access ENABLE ROW LEVEL SECURITY;

-- A role vendorai_app existe em produção; em bancos de homologação/replicação
-- ela pode não existir. Sem a role, as policies ficam para o pipeline
-- privilegiado criar depois (o dono da tabela já ignora RLS).
DO $policy$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vendorai_app') THEN
    RAISE NOTICE 'role vendorai_app ausente; policy vendorai_tenant_access ignorada';
    RETURN;
  END IF;
  CREATE POLICY vendorai_tenant_access
    ON crm_function_stage_access
    AS PERMISSIVE
    FOR ALL
    TO vendorai_app
    USING (
      app_security.is_super_admin()
      OR tenant_id = app_security.current_tenant_id()
    )
    WITH CHECK (
      app_security.is_super_admin()
      OR tenant_id = app_security.current_tenant_id()
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $policy$;

DO $policy$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vendorai_app') THEN
    RAISE NOTICE 'role vendorai_app ausente; policy vendorai_tenant_guard ignorada';
    RETURN;
  END IF;
  CREATE POLICY vendorai_tenant_guard
    ON crm_function_stage_access
    AS RESTRICTIVE
    FOR ALL
    TO vendorai_app
    USING (
      app_security.is_super_admin()
      OR tenant_id = app_security.current_tenant_id()
    )
    WITH CHECK (
      app_security.is_super_admin()
      OR tenant_id = app_security.current_tenant_id()
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $policy$;
