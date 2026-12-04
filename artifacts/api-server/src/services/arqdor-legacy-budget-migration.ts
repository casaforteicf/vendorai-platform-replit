import crypto from "node:crypto";
import { pool } from "@workspace/db";
import {
  LEGACY_BUDGET_MARKER,
  mapLegacyBudgetItem,
  sumMappedItems,
} from "../lib/arqdor-legacy-budget-migration.js";

export interface LegacyBudgetMigrationResult {
  status: "migrated" | "already_migrated" | "no_legacy_items" | "not_found";
  projectId: string;
  budgetId?: string;
  legacyItems?: number;
  migratedItems?: number;
  totals?: { material: number; labor: number; total: number };
}

/**
 * Importa uma única vez os itens do orçamento legado de um projeto para o
 * motor persistido. Roda em transação: ou o cabeçalho + itens entram juntos,
 * ou nada é alterado.
 */
export async function migrateLegacyBudgetForProject(
  tenantId: string,
  projectId: string,
): Promise<LegacyBudgetMigrationResult> {
  const project = await pool.query(
    `SELECT id, titulo FROM arch_projetos WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
    [projectId, tenantId],
  );
  if (!project.rows[0]) return { status: "not_found", projectId };

  const already = await pool.query(
    `SELECT b.id,
            (SELECT count(*)::int FROM arch_budget_items i WHERE i.budget_id = b.id AND i.deleted_at IS NULL) AS migrated_items
       FROM arch_budgets b
      WHERE b.tenant_id = $1 AND b.project_id = $2 AND b.deleted_at IS NULL
        AND b.notes LIKE $3
      LIMIT 1`,
    [tenantId, projectId, `${LEGACY_BUDGET_MARKER}%`],
  );
  if (already.rows[0]) {
    return {
      status: "already_migrated",
      projectId,
      budgetId: already.rows[0].id,
      migratedItems: Number(already.rows[0].migrated_items ?? 0),
    };
  }

  const legacy = await pool.query(
    `SELECT id, projeto_id, categoria, descricao, quantidade, unidade,
            valor_unitario, valor_total, fornecedor, produto_id, gerado_por_ia
       FROM arch_orcamento_itens
      WHERE projeto_id = $1
      ORDER BY id`,
    [projectId],
  );
  if (!legacy.rows.length) return { status: "no_legacy_items", projectId };

  const mapped = legacy.rows.map((row, index) => mapLegacyBudgetItem(row, index));
  const totals = sumMappedItems(mapped);
  const budgetId = crypto.randomUUID();
  const title = `Orçamento migrado — ${String(project.rows[0].titulo ?? "projeto")}`.slice(0, 200);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO arch_budgets (
         id, tenant_id, project_id, title, status, version,
         subtotal_material, subtotal_labor, subtotal,
         discount_type, discount_value, discount_total, grand_total,
         notes, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,'draft',1,$5,$6,$7,'fixed',0,0,$7,$8,now(),now())`,
      [
        budgetId, tenantId, projectId, title,
        totals.material, totals.labor, totals.total,
        `${LEGACY_BUDGET_MARKER} Itens importados de arch_orcamento_itens; revise antes de enviar.`,
      ],
    );

    for (const item of mapped) {
      await client.query(
        `INSERT INTO arch_budget_items (
           id, tenant_id, budget_id, project_id, item, description, type,
           quantity, unit, material_value, labor_value, unit_total,
           total_material, total_labor, total, supplier_name, product_name,
           visible_to_client, sort_order, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,true,$18,now(),now())`,
        [
          crypto.randomUUID(), tenantId, budgetId, projectId,
          item.item, item.description, item.type,
          item.quantity, item.unit, item.materialValue, item.laborValue,
          item.materialValue + item.laborValue,
          item.totalMaterial, item.totalLabor, item.total,
          item.supplierName, item.productName, item.sortOrder,
        ],
      );
    }

    await client.query("COMMIT");
    return {
      status: "migrated",
      projectId,
      budgetId,
      legacyItems: legacy.rows.length,
      migratedItems: mapped.length,
      totals,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Lista projetos do tenant com itens legados e o estado da conciliação. */
export async function legacyBudgetReconciliation(tenantId: string) {
  const result = await pool.query(
    `SELECT p.id AS project_id,
            p.titulo,
            (SELECT count(*)::int FROM arch_orcamento_itens i WHERE i.projeto_id = p.id) AS legacy_items,
            (SELECT COALESCE(sum(i.valor_total), 0)::numeric FROM arch_orcamento_itens i WHERE i.projeto_id = p.id) AS legacy_total,
            b.id AS budget_id,
            b.grand_total,
            (SELECT count(*)::int FROM arch_budget_items bi WHERE bi.budget_id = b.id AND bi.deleted_at IS NULL) AS budget_items
       FROM arch_projetos p
       LEFT JOIN arch_budgets b
         -- arch_budgets usa uuid; arch_projetos usa text. Cast explícito evita
         -- "operator does not exist: uuid = text" no runtime (achado do E2E).
         ON b.tenant_id::text = p.tenant_id AND b.project_id::text = p.id AND b.deleted_at IS NULL
        AND b.notes LIKE $2
      WHERE p.tenant_id = $1
        AND EXISTS (SELECT 1 FROM arch_orcamento_itens i WHERE i.projeto_id = p.id)
      ORDER BY p.updated_at DESC
      LIMIT 500`,
    [tenantId, `${LEGACY_BUDGET_MARKER}%`],
  );

  return result.rows.map(row => ({
    projectId: row.project_id,
    titulo: row.titulo,
    legacyItems: Number(row.legacy_items ?? 0),
    legacyTotal: Number(row.legacy_total ?? 0),
    budgetId: row.budget_id ?? null,
    budgetItems: Number(row.budget_items ?? 0),
    budgetTotal: row.grand_total == null ? null : Number(row.grand_total),
    reconciled: Boolean(row.budget_id) &&
      Number(row.legacy_items ?? 0) === Number(row.budget_items ?? 0),
  }));
}
