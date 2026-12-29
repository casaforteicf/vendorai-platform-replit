BEGIN;
CREATE TABLE rms_tariff (
 tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 stay date NOT NULL, category text NOT NULL, plan text NOT NULL,
 revision int NOT NULL, payload jsonb NOT NULL, author_id text NOT NULL,
 saved_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (tenant_id,stay,category,plan,revision)
);
CREATE TABLE rms_history (
 tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 stay date NOT NULL, observed timestamptz NOT NULL DEFAULT clock_timestamp(), booked int NOT NULL,
 PRIMARY KEY (tenant_id,stay,observed)
);
ALTER TABLE rms_tariff ENABLE ROW LEVEL SECURITY;
CREATE POLICY scoped ON rms_tariff USING (tenant_id=current_setting('app.tenant_id',true)) WITH CHECK (tenant_id=current_setting('app.tenant_id',true));
ALTER TABLE rms_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY scoped ON rms_history USING (tenant_id=current_setting('app.tenant_id',true)) WITH CHECK (tenant_id=current_setting('app.tenant_id',true));
DO $$ BEGIN
 IF EXISTS (SELECT FROM pg_roles WHERE rolname='vendorai_app_login') THEN
 GRANT SELECT,INSERT ON rms_history,rms_tariff TO vendorai_app_login;
 END IF;
END $$;
CREATE FUNCTION rms_capture() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.uh IS NOT NULL THEN
 INSERT INTO rms_history(tenant_id,stay,booked) VALUES(NEW.tenant_id,NEW.data,NEW.uh) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
EXCEPTION WHEN OTHERS THEN
 RAISE WARNING 'rms_capture %',SQLSTATE;
 RETURN NEW;
END $$;
CREATE TRIGGER rms_capture_day AFTER INSERT OR UPDATE OF uh ON ab_ocupacao_diaria
FOR EACH ROW EXECUTE FUNCTION rms_capture();
INSERT INTO rms_history(tenant_id,stay,booked)
 SELECT tenant_id,data,uh FROM ab_ocupacao_diaria WHERE uh IS NOT NULL AND data>=current_date ON CONFLICT DO NOTHING;
COMMIT;
