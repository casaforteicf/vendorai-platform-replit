import { pgTable, text, varchar, timestamp, integer, numeric, index } from "drizzle-orm/pg-core";
import { arqCopilotSessionsTable } from "./arq_copilot_sessions";

export const arqCopilotMessagesTable = pgTable("arq_copilot_messages", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  sessionId: text("session_id").notNull().references(() => arqCopilotSessionsTable.id, { onDelete: "cascade" }),
  tenantId: text("tenant_id").notNull(),
  role: varchar("role", { length: 16 }).$type<"user" | "assistant">().notNull(),
  content: text("content").notNull(),
  provider: varchar("provider", { length: 60 }),
  model: varchar("model", { length: 80 }),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  costUsd: numeric("cost_usd", { precision: 12, scale: 6 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  index("arq_copilot_messages_session_idx").on(table.sessionId, table.createdAt),
]);
