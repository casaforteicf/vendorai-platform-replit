// Pipelines do CRM por tenant.
//
// Antes desta tabela as abas eram fixas no frontend e o tenant só conseguia
// configurar as etapas. Agora a lista, o rótulo, a ordem e o arquivamento de
// cada pipeline são dados do tenant — a `key` continua estável (é o vínculo
// com negócios, etapas, filtros, relatórios e automações) e o nome é apenas o
// rótulo editável.
import { pgTable, text, timestamp, integer, boolean, uniqueIndex, index } from "drizzle-orm/pg-core";
import { tenantsTable } from "./tenants";

export const crmPipelinesTable = pgTable("crm_pipelines", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
  // Identificador estável do módulo por trás da pipeline (catálogo em
  // @workspace/vendor-brain/crm-pipelines). Nunca muda ao renomear.
  key: text("key").notNull(),
  label: text("label").notNull(),
  ordem: integer("ordem").notNull().default(0),
  isSystem: boolean("is_system").notNull().default(true),
  // Pipeline arquivada continua no banco com negócios e histórico; some da
  // navegação ativa até ser restaurada.
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  archivedBy: text("archived_by"),
  // Controle otimista de concorrência: cada alteração de configuração
  // incrementa a versão. Quem salvar com a versão antiga recebe 409.
  versao: integer("versao").notNull().default(1),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => ({
  tenantKeyUnique: uniqueIndex("crm_pipelines_tenant_key_uq").on(table.tenantId, table.key),
  tenantOrderIndex: index("crm_pipelines_tenant_order_idx").on(table.tenantId, table.ordem),
}));

export type CrmPipeline = typeof crmPipelinesTable.$inferSelect;
export type NewCrmPipeline = typeof crmPipelinesTable.$inferInsert;
