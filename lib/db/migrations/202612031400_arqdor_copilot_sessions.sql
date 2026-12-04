-- P2 — auditoria Arqdor 03/12/2026 (ARQ-010).
-- Sessão durável do copiloto: o histórico deixa de depender só do cliente.
CREATE TABLE IF NOT EXISTS arq_copilot_sessions (
  id          text PRIMARY KEY,
  tenant_id   text NOT NULL,
  project_id  text NULL,
  user_id     text NOT NULL,
  title       text NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS arq_copilot_sessions_scope_idx
  ON arq_copilot_sessions (tenant_id, user_id, project_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS arq_copilot_messages (
  id            text PRIMARY KEY,
  session_id    text NOT NULL REFERENCES arq_copilot_sessions(id) ON DELETE CASCADE,
  tenant_id     text NOT NULL,
  role          varchar(16) NOT NULL CHECK (role IN ('user', 'assistant')),
  content       text NOT NULL,
  provider      varchar(60) NULL,
  model         varchar(80) NULL,
  input_tokens  integer NULL,
  output_tokens integer NULL,
  cost_usd      numeric(12, 6) NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS arq_copilot_messages_session_idx
  ON arq_copilot_messages (session_id, created_at ASC);
