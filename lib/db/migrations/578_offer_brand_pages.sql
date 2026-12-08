-- 578_offer_brand_pages.sql
-- Páginas de oferta com a marca do tenant: registro estável + revisões
-- separadas de prévia e publicação. Reaproveita media_brand_video_kits,
-- media_assets, pacotes, campaigns e o canal oficial de WhatsApp.

CREATE TABLE IF NOT EXISTS offer_pages (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  page_type text NOT NULL DEFAULT 'pacote_completo',
  source_type text NOT NULL DEFAULT 'manual',
  source_id text,
  source_version text,
  offer_data jsonb NOT NULL DEFAULT '{"title":""}'::jsonb,
  field_sources jsonb NOT NULL DEFAULT '{}'::jsonb,
  brand_snapshot jsonb,
  draft_revision_id text,
  published_revision_id text,
  published_at timestamptz,
  created_by_user_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT offer_pages_status_check CHECK (status IN ('draft', 'published', 'archived')),
  CONSTRAINT offer_pages_type_check CHECK (page_type IN ('pacote_completo', 'captacao_interesse')),
  CONSTRAINT offer_pages_source_check CHECK (source_type IN ('pacote', 'campanha', 'manual')),
  CONSTRAINT offer_pages_slug_key UNIQUE (slug)
);

CREATE INDEX IF NOT EXISTS offer_pages_tenant_updated_idx
  ON offer_pages (tenant_id, updated_at DESC);

-- Idempotência para bancos que aplicaram uma versão anterior deste arquivo.
ALTER TABLE offer_pages
  ADD COLUMN IF NOT EXISTS field_sources jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS offer_page_revisions (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  page_id text NOT NULL REFERENCES offer_pages(id) ON DELETE CASCADE,
  revision_number integer NOT NULL,
  kind text NOT NULL DEFAULT 'preview',
  state text NOT NULL DEFAULT 'draft',
  config jsonb NOT NULL,
  html text NOT NULL,
  validation jsonb,
  parent_revision_id text,
  created_by_user_id text,
  approved_at timestamptz,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT offer_page_revisions_kind_check CHECK (kind IN ('preview', 'published')),
  CONSTRAINT offer_page_revisions_state_check CHECK (state IN ('draft', 'approved', 'published', 'superseded', 'restored')),
  CONSTRAINT offer_page_revisions_number_uq UNIQUE (page_id, revision_number)
);

CREATE INDEX IF NOT EXISTS offer_page_revisions_page_created_idx
  ON offer_page_revisions (tenant_id, page_id, created_at DESC);

-- FKs opcionais para a revisão corrente da página. ON DELETE SET NULL evita
-- que apagar uma revisão antiga derrube a página inteira.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'offer_pages_draft_revision_fk') THEN
    ALTER TABLE offer_pages
      ADD CONSTRAINT offer_pages_draft_revision_fk
      FOREIGN KEY (draft_revision_id) REFERENCES offer_page_revisions(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'offer_pages_published_revision_fk') THEN
    ALTER TABLE offer_pages
      ADD CONSTRAINT offer_pages_published_revision_fk
      FOREIGN KEY (published_revision_id) REFERENCES offer_page_revisions(id) ON DELETE SET NULL;
  END IF;
END $$;

ALTER TABLE offer_pages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS offer_pages_tenant_isolation ON offer_pages;
CREATE POLICY offer_pages_tenant_isolation ON offer_pages
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE offer_page_revisions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS offer_page_revisions_tenant_isolation ON offer_page_revisions;
CREATE POLICY offer_page_revisions_tenant_isolation ON offer_page_revisions
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

-- Leitura pública: somente a página publicada e a revisão efetivamente
-- publicada. Prévia continua exigindo o tenant autenticado.
DROP POLICY IF EXISTS offer_pages_public_read ON offer_pages;
CREATE POLICY offer_pages_public_read ON offer_pages
  FOR SELECT
  USING (status = 'published');

DROP POLICY IF EXISTS offer_page_revisions_public_read ON offer_page_revisions;
CREATE POLICY offer_page_revisions_public_read ON offer_page_revisions
  FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM offer_pages p
     WHERE p.id = offer_page_revisions.page_id
       AND p.published_revision_id = offer_page_revisions.id
       AND p.status = 'published'
  ));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vendorai_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON offer_pages TO vendorai_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON offer_page_revisions TO vendorai_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vendorai_app_login') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON offer_pages TO vendorai_app_login;
    GRANT SELECT, INSERT, UPDATE, DELETE ON offer_page_revisions TO vendorai_app_login;
  END IF;
END $$;
