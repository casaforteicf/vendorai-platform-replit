-- P0 — auditoria Arqdor 03/12/2026 (ARQ-008).
-- Trilha de auditoria das substituições atômicas de objetos/materiais.
CREATE TABLE IF NOT EXISTS arq_project_write_audit (
  id            text PRIMARY KEY,
  tenant_id     text NOT NULL,
  project_id    text NOT NULL,
  actor_user_id text NOT NULL,
  resource      text NOT NULL CHECK (resource IN ('objects', 'materials')),
  item_count    integer NOT NULL,
  revision      text NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS arq_project_write_audit_scope_idx
  ON arq_project_write_audit (tenant_id, project_id, created_at DESC);
