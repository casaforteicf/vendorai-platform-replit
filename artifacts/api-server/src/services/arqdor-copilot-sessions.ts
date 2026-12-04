import crypto from "node:crypto";
import { withTenantClient } from "../lib/tenant-context";

/**
 * P2 — auditoria Arqdor 03/12/2026 (ARQ-010).
 *
 * Sessão e mensagens do copiloto passam a viver no servidor, sempre escopadas
 * por (tenant, usuário, projeto). O cliente pode reenviar o histórico por
 * compatibilidade, mas a fonte de continuidade é o banco.
 */
export interface CopilotSessionRow {
  id: string;
  tenant_id: string;
  project_id: string | null;
  user_id: string;
  title: string | null;
  created_at: string;
  updated_at: string;
}

export interface CopilotMessageRow {
  id: string;
  session_id: string;
  role: "user" | "assistant";
  content: string;
  provider: string | null;
  model: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  cost_usd: string | null;
  created_at: string;
}

export async function getOrCreateCopilotSession(input: {
  tenantId: string;
  userId: string;
  projectId?: string | null;
  sessionId?: string | null;
  title?: string | null;
}): Promise<CopilotSessionRow | null> {
  if (input.sessionId) {
    const found = await withTenantClient(input.tenantId, (client) => client.query<CopilotSessionRow>(
      `SELECT * FROM arq_copilot_sessions
        WHERE id = $1 AND tenant_id = $2 AND user_id = $3
        LIMIT 1`,
      [input.sessionId, input.tenantId, input.userId],
    ));
    if (found.rows[0]) return found.rows[0];
    // Sessão citada não existe mais (limpeza/rollback): cria uma nova em vez
    // de travar a conversa. O vínculo tenant+usuário continua obrigatório.
  }

  const inserted = await withTenantClient(input.tenantId, (client) => client.query<CopilotSessionRow>(
    `INSERT INTO arq_copilot_sessions (id, tenant_id, project_id, user_id, title)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [
      crypto.randomUUID(),
      input.tenantId,
      input.projectId ?? null,
      input.userId,
      (input.title ?? "Conversa").slice(0, 200),
    ],
  ));
  return inserted.rows[0] ?? null;
}

export async function appendCopilotExchange(input: {
  sessionId: string;
  tenantId: string;
  userId: string;
  userContent: string;
  assistant: {
    content: string;
    provider?: string | null;
    model?: string | null;
    inputTokens?: number | null;
    outputTokens?: number | null;
    costUsd?: number | null;
  };
}): Promise<boolean> {
  return withTenantClient(input.tenantId, async (client) => {
    const owned = await client.query(
      `SELECT id FROM arq_copilot_sessions
        WHERE id = $1 AND tenant_id = $2 AND user_id = $3
        FOR UPDATE`,
      [input.sessionId, input.tenantId, input.userId],
    );
    if (!owned.rowCount) return false;

    await client.query(
      `INSERT INTO arq_copilot_messages (id, session_id, tenant_id, role, content)
       VALUES ($1, $2, $3, 'user', $4)`,
      [crypto.randomUUID(), input.sessionId, input.tenantId, input.userContent],
    );
    await client.query(
      `INSERT INTO arq_copilot_messages
         (id, session_id, tenant_id, role, content, provider, model, input_tokens, output_tokens, cost_usd)
       VALUES ($1, $2, $3, 'assistant', $4, $5, $6, $7, $8, $9)`,
      [
        crypto.randomUUID(), input.sessionId, input.tenantId, input.assistant.content,
        input.assistant.provider ?? null, input.assistant.model ?? null,
        input.assistant.inputTokens ?? null, input.assistant.outputTokens ?? null,
        input.assistant.costUsd ?? null,
      ],
    );
    await client.query(
      `UPDATE arq_copilot_sessions SET updated_at = now() WHERE id = $1`,
      [input.sessionId],
    );
    return true;
  });
}

export async function listCopilotSessions(
  tenantId: string,
  userId: string,
  projectId?: string | null,
): Promise<CopilotSessionRow[]> {
  const result = await withTenantClient(tenantId, (client) => client.query<CopilotSessionRow>(
    `SELECT * FROM arq_copilot_sessions
      WHERE tenant_id = $1 AND user_id = $2
        AND ($3::text IS NULL OR project_id = $3)
      ORDER BY updated_at DESC
      LIMIT 20`,
    [tenantId, userId, projectId ?? null],
  ));
  return result.rows;
}

export async function getCopilotSessionWithMessages(
  tenantId: string,
  userId: string,
  sessionId: string,
): Promise<{ session: CopilotSessionRow; messages: CopilotMessageRow[] } | null> {
  return withTenantClient(tenantId, async (client) => {
    const session = await client.query<CopilotSessionRow>(
      `SELECT * FROM arq_copilot_sessions
        WHERE id = $1 AND tenant_id = $2 AND user_id = $3
        LIMIT 1`,
      [sessionId, tenantId, userId],
    );
    if (!session.rows[0]) return null;

    const messages = await client.query<CopilotMessageRow>(
      `SELECT id, session_id, role, content, provider, model,
              input_tokens, output_tokens, cost_usd, created_at
         FROM arq_copilot_messages
        WHERE session_id = $1 AND tenant_id = $2
        ORDER BY created_at ASC, id ASC
        LIMIT 200`,
      [sessionId, tenantId],
    );
    return { session: session.rows[0], messages: messages.rows };
  });
}

/** Últimas N mensagens para alimentar o orquestrador com continuidade real. */
export async function recentCopilotHistory(
  sessionId: string,
  tenantId: string,
  limit = 8,
): Promise<Array<{ role: "user" | "assistant"; content: string }>> {
  const result = await withTenantClient(tenantId, (client) => client.query<{ role: "user" | "assistant"; content: string }>(
    `SELECT role, content FROM (
       SELECT role, content, created_at, id
         FROM arq_copilot_messages
        WHERE session_id = $1 AND tenant_id = $2
        ORDER BY created_at DESC, id DESC
        LIMIT $3
     ) recent
     ORDER BY created_at ASC, id ASC`,
    [sessionId, tenantId, limit],
  ));
  return result.rows;
}
