-- P1 — auditoria Arqdor 03/12/2026 (ARQ-018).
-- Storyboard e comentários do Render Studio deixam de ser apenas estado local.
CREATE TABLE IF NOT EXISTS arq_render_storyboards (
  id          text PRIMARY KEY,
  tenant_id   text NOT NULL,
  project_id  text NOT NULL,
  version_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_by  text NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS arq_render_storyboards_scope_idx
  ON arq_render_storyboards (tenant_id, project_id);

CREATE TABLE IF NOT EXISTS arq_render_comments (
  id             text PRIMARY KEY,
  tenant_id      text NOT NULL,
  project_id     text NOT NULL,
  render_id      text NOT NULL,
  author_user_id text NOT NULL,
  author_name    text NOT NULL,
  text           text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS arq_render_comments_scope_idx
  ON arq_render_comments (tenant_id, project_id, created_at ASC);
