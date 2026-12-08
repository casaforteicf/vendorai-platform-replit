-- 202612081500_crm_pipelines.sql
-- Pipelines do CRM por tenant: rótulo, ordem e arquivamento editáveis.
-- A `key` é estável e continua sendo o vínculo com pipeline_stages, negócios,
-- work_cards e scout_oportunidades. Nenhum dado existente é migrado aqui; o
-- provisionamento preguiçoso (ensureTenantPipelines) preserva a configuração
-- atual de cada tenant na primeira leitura.

CREATE TABLE IF NOT EXISTS crm_pipelines (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  key text NOT NULL,
  label text NOT NULL,
  ordem integer NOT NULL DEFAULT 0,
  is_system boolean NOT NULL DEFAULT true,
  archived_at timestamptz,
  archived_by text,
  versao integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS crm_pipelines_tenant_key_uq ON crm_pipelines (tenant_id, key);
CREATE INDEX IF NOT EXISTS crm_pipelines_tenant_order_idx ON crm_pipelines (tenant_id, ordem);

ALTER TABLE crm_pipelines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_pipelines_tenant_isolation ON crm_pipelines;
CREATE POLICY crm_pipelines_tenant_isolation ON crm_pipelines
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vendorai_app_login') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON crm_pipelines TO vendorai_app_login';
  END IF;
END $$;
