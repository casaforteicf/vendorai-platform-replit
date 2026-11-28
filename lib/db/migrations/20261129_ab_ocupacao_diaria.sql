CREATE TABLE IF NOT EXISTS ab_ocupacao_diaria (
 tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 data date NOT NULL,
 adultos integer CHECK (adultos >= 0),
 criancas integer CHECK (criancas >= 0),
 uh integer CHECK (uh >= 0),
 chegadas integer CHECK (chegadas >= 0),
 saidas integer CHECK (saidas >= 0),
 funcionarios integer CHECK (funcionarios >= 0),
 eventos integer CHECK (eventos >= 0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (tenant_id,data)
);
ALTER TABLE ab_ocupacao_diaria ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ab_ocupacao_diaria_tenant ON ab_ocupacao_diaria;
CREATE POLICY ab_ocupacao_diaria_tenant ON ab_ocupacao_diaria USING (tenant_id = current_setting('app.tenant_id',true)) WITH CHECK (tenant_id = current_setting('app.tenant_id',true));
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='vendorai_app_login') THEN
 GRANT SELECT,INSERT,UPDATE,DELETE ON ab_ocupacao_diaria TO vendorai_app_login;
 END IF;
END $$;
