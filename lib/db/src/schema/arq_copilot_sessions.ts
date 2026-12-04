import { pgTable, text, timestamp, index } from "drizzle-orm/pg-core";

/** P2 (ARQ-010): sessão durável de conversa do copiloto por tenant/projeto/usuário. */
export const arqCopilotSessionsTable = pgTable("arq_copilot_sessions", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text("tenant_id").notNull(),
  projectId: text("project_id"),
  userId: text("user_id").notNull(),
  title: text("title"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  index("arq_copilot_sessions_scope_idx").on(table.tenantId, table.userId, table.projectId, table.updatedAt),
]);
