-- ARQDOR-1207 — alinhamento aditivo do banco de HOMOLOGAÇÃO ao schema de produção.
--
-- Contexto: `vendorai_homolog` estava com 21 de 462 migrations aplicadas e
-- divergia de produção. Sem isso, o worker da fila de render falhava a cada ~2s
-- (`column r.started_at does not exist`) e duas rotas do Arqdor respondiam 500.
--
-- Tudo aqui é ADITIVO e IDEMPOTENTE (IF NOT EXISTS). Nada é removido ou
-- alterado de forma destrutiva. NÃO aplicar em produção: os objetos já existem lá.
--
-- Aplicado em 2026-12-07 no banco `vendorai_homolog` do container
-- `vendorai-homolog-db`.

BEGIN;

-- 1) Especificação / orçamento: 42 colunas que faltavam (171 = 171 com produção).
ALTER TABLE arch_budget_items ADD COLUMN IF NOT EXISTS composition_id text;
ALTER TABLE arch_budget_items ADD COLUMN IF NOT EXISTS composition_code text;
ALTER TABLE arch_budget_items ADD COLUMN IF NOT EXISTS sale_total numeric;
ALTER TABLE arch_budget_items ADD COLUMN IF NOT EXISTS specification_outdated boolean NOT NULL DEFAULT false;
ALTER TABLE arch_budget_items ADD COLUMN IF NOT EXISTS specification_revision text;
ALTER TABLE arch_budget_items ADD COLUMN IF NOT EXISTS specification_impact text;
ALTER TABLE arch_budget_items ADD COLUMN IF NOT EXISTS catalog_code text;
ALTER TABLE arch_budgets ADD COLUMN IF NOT EXISTS sale_total numeric;
ALTER TABLE arch_budgets ADD COLUMN IF NOT EXISTS sale_source text NOT NULL DEFAULT 'manual';
ALTER TABLE arch_budgets ADD COLUMN IF NOT EXISTS specification_outdated boolean NOT NULL DEFAULT false;
ALTER TABLE arch_budgets ADD COLUMN IF NOT EXISTS specification_revision text;
ALTER TABLE arch_spec_items ADD COLUMN IF NOT EXISTS valor_material numeric;
ALTER TABLE arch_spec_items ADD COLUMN IF NOT EXISTS valor_mao_de_obra numeric;
ALTER TABLE arch_spec_items ADD COLUMN IF NOT EXISTS fornecedor_usuario text;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS source_type text NOT NULL DEFAULT 'manual';
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS project_revision text;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS revision_impact text NOT NULL DEFAULT 'unchanged';
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS geometry_hash text;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS quantity_source text NOT NULL DEFAULT 'pending';
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS measurement_source text NOT NULL DEFAULT 'pending';
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS measurement_revision text;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS width_mm numeric;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS height_mm numeric;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS depth_mm numeric;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS length_mm numeric;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS area_m2 numeric;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS perimeter_m numeric;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS volume_m3 numeric;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS waste_factor numeric NOT NULL DEFAULT 0;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS purchase_quantity numeric;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS package_yield numeric;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS last_project_sync_at timestamp with time zone;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS removed_from_project_at timestamp with time zone;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS measurement_confirmed_at timestamp with time zone;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS measurement_confirmed_by uuid;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS technical_approval_status text NOT NULL DEFAULT 'pending';
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS technical_approved_at timestamp with time zone;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS technical_approved_by text;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS technical_approval_note text;
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS purchase_mode text NOT NULL DEFAULT 'same_unit';
ALTER TABLE arch_spec_objects ADD COLUMN IF NOT EXISTS purchase_unit text;

-- 2) Render: colunas que o worker da fila usa.
ALTER TABLE arch_ai_renders ADD COLUMN IF NOT EXISTS requested_resolution character varying;
ALTER TABLE arch_ai_renders ADD COLUMN IF NOT EXISTS requested_aspect_ratio character varying;
ALTER TABLE arch_ai_renders ADD COLUMN IF NOT EXISTS native_width integer;
ALTER TABLE arch_ai_renders ADD COLUMN IF NOT EXISTS native_height integer;
ALTER TABLE arch_ai_renders ADD COLUMN IF NOT EXISTS final_width integer;
ALTER TABLE arch_ai_renders ADD COLUMN IF NOT EXISTS final_height integer;
ALTER TABLE arch_ai_renders ADD COLUMN IF NOT EXISTS upscaled boolean NOT NULL DEFAULT false;
ALTER TABLE arch_ai_renders ADD COLUMN IF NOT EXISTS cost_actual_usd numeric;
ALTER TABLE arch_ai_renders ADD COLUMN IF NOT EXISTS error_code character varying;
ALTER TABLE arch_ai_renders ADD COLUMN IF NOT EXISTS queued_at timestamp with time zone NOT NULL DEFAULT now();
ALTER TABLE arch_ai_renders ADD COLUMN IF NOT EXISTS started_at timestamp with time zone;
ALTER TABLE arch_ai_renders ADD COLUMN IF NOT EXISTS finished_at timestamp with time zone;

-- 3) Auditoria de escrita por projeto (rota /arq/projects/:id/write-audit).
--    Sem RLS: o schema `app_security` (usado pelas policies de produção) não
--    existe nesta homologação.
CREATE TABLE IF NOT EXISTS arq_project_write_audit (
    id text NOT NULL,
    tenant_id text NOT NULL,
    project_id text NOT NULL,
    actor_user_id text NOT NULL,
    resource text NOT NULL,
    item_count integer NOT NULL,
    revision text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT arq_project_write_audit_resource_check CHECK ((resource = ANY (ARRAY['objects'::text, 'materials'::text])))
);
ALTER TABLE arq_project_write_audit DROP CONSTRAINT IF EXISTS arq_project_write_audit_pkey;
ALTER TABLE arq_project_write_audit ADD CONSTRAINT arq_project_write_audit_pkey PRIMARY KEY (id);
CREATE INDEX IF NOT EXISTS arq_project_write_audit_scope_idx
    ON arq_project_write_audit USING btree (tenant_id, project_id, created_at DESC);

-- 4) Vídeo de render (rota /arch/ai-render-video/:id).
CREATE TABLE IF NOT EXISTS arch_render_videos (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    tenant_id text NOT NULL,
    render_id text NOT NULL,
    movement text NOT NULL,
    aspect_ratio text DEFAULT '16:9'::text NOT NULL,
    status text DEFAULT 'queued'::text NOT NULL,
    provider text,
    model text,
    provider_prediction_id text,
    video_url text,
    error_message text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    completed_at timestamp without time zone
);
ALTER TABLE arch_render_videos DROP CONSTRAINT IF EXISTS arch_render_videos_pkey;
ALTER TABLE arch_render_videos ADD CONSTRAINT arch_render_videos_pkey PRIMARY KEY (id);
CREATE INDEX IF NOT EXISTS arch_render_videos_tenant_render_idx
    ON arch_render_videos USING btree (tenant_id, render_id, created_at DESC);
ALTER TABLE arch_render_videos DROP CONSTRAINT IF EXISTS arch_render_videos_render_id_fkey;
ALTER TABLE arch_render_videos ADD CONSTRAINT arch_render_videos_render_id_fkey
    FOREIGN KEY (render_id) REFERENCES arch_ai_renders(id) ON DELETE CASCADE;
ALTER TABLE arch_render_videos DROP CONSTRAINT IF EXISTS arch_render_videos_tenant_id_fkey;
ALTER TABLE arch_render_videos ADD CONSTRAINT arch_render_videos_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;

-- 5) Leitura de storage (/api/storage/objects/*) — descoberto após o render real.
--    A consulta de autorização referencia messages.media_url e as tabelas
--    tenant_themes / obra_portal_documents; sem elas TODA leitura de objeto
--    respondia 500, então um render pago era gerado e não podia ser exibido.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS media_url text;

CREATE TABLE IF NOT EXISTS tenant_themes (
    id text NOT NULL,
    tenant_id text NOT NULL,
    logo_url text,
    logo_light_bg_url text,
    logo_dark_bg_url text,
    logo_icon_url text,
    primary_color text,
    secondary_color text,
    accent_color text,
    text_on_primary text,
    extracted_palette jsonb,
    extracted_at timestamp with time zone,
    confirmed_at timestamp with time zone,
    confirmed_by text,
    status text DEFAULT 'proposed'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);
ALTER TABLE tenant_themes DROP CONSTRAINT IF EXISTS tenant_themes_pkey;
ALTER TABLE tenant_themes ADD CONSTRAINT tenant_themes_pkey PRIMARY KEY (id);
ALTER TABLE tenant_themes DROP CONSTRAINT IF EXISTS tenant_themes_tenant_id_key;
ALTER TABLE tenant_themes ADD CONSTRAINT tenant_themes_tenant_id_key UNIQUE (tenant_id);
CREATE INDEX IF NOT EXISTS tenant_themes_tenant_idx ON tenant_themes USING btree (tenant_id);

CREATE TABLE IF NOT EXISTS obra_portal_documents (
    id text NOT NULL,
    tenant_id text NOT NULL,
    obra_id text NOT NULL,
    categoria text DEFAULT 'documento'::text NOT NULL,
    titulo text NOT NULL,
    descricao text,
    url text NOT NULL,
    mime_type text,
    versao text,
    publicado_cliente boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    publication_state text DEFAULT 'interno'::text NOT NULL,
    allow_download boolean DEFAULT true NOT NULL,
    visible_roles jsonb DEFAULT '[]'::jsonb NOT NULL,
    visibility text DEFAULT 'interno'::text NOT NULL,
    CONSTRAINT obra_portal_documents_publication_state_chk CHECK ((publication_state = ANY (ARRAY['interno'::text, 'compartilhavel'::text, 'publicado'::text, 'arquivado'::text])))
);
ALTER TABLE obra_portal_documents DROP CONSTRAINT IF EXISTS obra_portal_documents_pkey;
ALTER TABLE obra_portal_documents ADD CONSTRAINT obra_portal_documents_pkey PRIMARY KEY (id);
CREATE INDEX IF NOT EXISTS idx_obra_portal_documents_obra ON obra_portal_documents USING btree (obra_id, categoria);
ALTER TABLE obra_portal_documents DROP CONSTRAINT IF EXISTS obra_portal_documents_obra_id_fkey;
ALTER TABLE obra_portal_documents ADD CONSTRAINT obra_portal_documents_obra_id_fkey
    FOREIGN KEY (obra_id) REFERENCES obras(id) ON DELETE CASCADE;
ALTER TABLE obra_portal_documents DROP CONSTRAINT IF EXISTS obra_portal_documents_tenant_id_fkey;
ALTER TABLE obra_portal_documents ADD CONSTRAINT obra_portal_documents_tenant_id_fkey
    FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;

COMMIT;

-- 6) Storage de objetos em homologação (feito no container, não no banco):
--    R2_* + PRIVATE_OBJECT_DIR=/vendorai-uploads/homolog-e2e/.private
--    PUBLIC_OBJECT_SEARCH_PATHS=/vendorai-uploads/homolog-e2e/public
--    Prefixo segregado: nada cai no namespace de produção.
--    Aplicado via HOMOLOG_ONLY=1 DEPLOY_IMAGE=... HOMOLOG_EXTRA_ENV=...

-- NÃO portado de propósito (lacuna de feature, não de schema):
--   * arch_rfq_invitations / arch_rfq_public_bundle() — a feature de RFQ pública
--     não existe nesta homologação; portar exigiria trazer as tabelas todas.
--   * policies de RLS (schema app_security ausente).
