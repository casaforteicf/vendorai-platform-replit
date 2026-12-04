// Liberação de visibilidade do CRM por função e etapa operacional.
//
// Uma linha = a função (custom ou override de função padrão) enxerga e
// trabalha todos os leads cujo card operacional está naquela (pipeline, etapa).
// Sem linha, vale a regra histórica: a função vê apenas os leads atribuídos.
//
// A liberação é explícita e configurada pelo admin do tenant na tela de
// Funções. Não derivamos de `pipeline_stages.responsaveis_funcoes`, que segue
// definindo apenas quem pode ser responsável pela etapa.
//
// Migration: lib/db/migrations/202612041200_crm_function_stage_access.sql
import { index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { tenantsTable } from "./tenants";
import { tenantUserFunctionsTable } from "./tenant_user_functions";

export const crmFunctionStageAccessTable = pgTable(
  "crm_function_stage_access",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenantsTable.id, { onDelete: "cascade" }),
    functionId: text("function_id")
      .notNull()
      .references(() => tenantUserFunctionsTable.id, { onDelete: "cascade" }),
    pipeline: text("pipeline").notNull(),
    stageKey: text("stage_key").notNull(),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("crm_function_stage_access_uq").on(t.tenantId, t.functionId, t.pipeline, t.stageKey),
    index("crm_function_stage_access_stage_idx").on(t.tenantId, t.pipeline, t.stageKey),
  ],
);

export type CrmFunctionStageAccess = typeof crmFunctionStageAccessTable.$inferSelect;
