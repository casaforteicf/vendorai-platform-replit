import { Router } from "express";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";
import {
  legacyBudgetReconciliation,
  migrateLegacyBudgetForProject,
} from "../services/arqdor-legacy-budget-migration.js";

// ─── Types ────────────────────────────────────────────────────────────────────
type BudgetStatus = "draft" | "in-review" | "sent" | "approved" | "rejected" | "archived";

interface BudgetPayload {
  projectId: string;
  ambienteId?: string | null;
  renderId?: string | null;
  title: string;
  clientName?: string | null;
  status?: BudgetStatus;
  discountType?: "percent" | "fixed";
  discountValue?: number;
  saleTotal?: number | null;
  saleSource?: "manual" | "proposal" | "imported" | "calculated";
  notes?: string | null;
  clientNotes?: string | null;
  internalNotes?: string | null;
}

interface BudgetItemPayload {
  budgetId: string;
  specObjectId?: string | null;
  projectId: string;
  ambienteId?: string | null;
  renderId?: string | null;
  item: string;
  description?: string | null;
  type?: string;
  quantity: number;
  unit: string;
  materialValue: number;
  laborValue: number;
  supplierName?: string | null;
  manufacturerName?: string | null;
  productName?: string | null;
  materialName?: string | null;
  catalogCode?: string | null;
  compositionId?: string | null;
  compositionCode?: string | null;
  visibleToClient?: boolean;
  sortOrder?: number;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function itemTotals(payload: Partial<BudgetItemPayload>) {
  const quantity = Number(payload.quantity ?? 1);
  const materialValue = Number(payload.materialValue ?? 0);
  const laborValue = Number(payload.laborValue ?? 0);
  return {
    unitTotal: materialValue + laborValue,
    totalMaterial: quantity * materialValue,
    totalLabor: quantity * laborValue,
    total: quantity * (materialValue + laborValue),
  };
}

function tenantId(req: any): string | null {
  return req?.user?.tenantId ?? req?.tenantId ?? null;
}

// ─── Service ──────────────────────────────────────────────────────────────────
async function recalculateBudget(budgetId: string) {
  const budgetOwner = await pool.query(
    `SELECT tenant_id FROM arch_budgets WHERE id = $1 LIMIT 1`,
    [budgetId],
  );
  const tenant = budgetOwner.rows[0]?.tenant_id ?? null;

  if (tenant) {
    await pool.query(
      `WITH composition_costs AS (
         SELECT
           c.id,
           c.codigo,
           c.tenant_id,
           COALESCE(SUM(CASE WHEN i.tipo = 'mao_de_obra' THEN 0 ELSE ci.quantidade::numeric * COALESCE(i.preco_unitario::numeric, 0) END), 0) AS material_value,
           COALESCE(SUM(CASE WHEN i.tipo = 'mao_de_obra' THEN ci.quantidade::numeric * COALESCE(i.preco_unitario::numeric, 0) ELSE 0 END), 0) AS labor_value
         FROM composicoes c
         LEFT JOIN composicao_insumos ci ON ci.composicao_id = c.id
         LEFT JOIN insumos i ON i.id = ci.insumo_id
        WHERE c.tenant_id::text = $2::text
          AND c.ativo = true
        GROUP BY c.id, c.codigo, c.tenant_id
       )
       UPDATE arch_budget_items abi
          SET composition_id = COALESCE(abi.composition_id, cc.id),
              material_value = cc.material_value,
              labor_value = cc.labor_value,
              unit_total = cc.material_value + cc.labor_value,
              total_material = abi.quantity::numeric * cc.material_value,
              total_labor = abi.quantity::numeric * cc.labor_value,
              total = abi.quantity::numeric * (cc.material_value + cc.labor_value),
              updated_at = now()
         FROM composition_costs cc
        WHERE abi.budget_id = $1
          AND abi.tenant_id::text = $2::text
          AND abi.deleted_at IS NULL
          AND (
            (abi.composition_id IS NOT NULL AND abi.composition_id = cc.id)
            OR
            (abi.composition_id IS NULL AND abi.composition_code IS NOT NULL AND lower(abi.composition_code) = lower(cc.codigo))
          )`,
      [budgetId, tenant],
    );
  }

  const itemsResult = await pool.query(
    `SELECT * FROM arch_budget_items WHERE budget_id = $1 AND deleted_at IS NULL`,
    [budgetId],
  );

  const subtotalMaterial = itemsResult.rows.reduce((s: number, r: any) => s + Number(r.total_material ?? 0), 0);
  const subtotalLabor = itemsResult.rows.reduce((s: number, r: any) => s + Number(r.total_labor ?? 0), 0);
  const subtotal = subtotalMaterial + subtotalLabor;

  const budgetResult = await pool.query(`SELECT * FROM arch_budgets WHERE id = $1`, [budgetId]);
  const budget = budgetResult.rows[0];

  const discountValue = Number(budget?.discount_value ?? 0);
  const discountTotal = budget?.discount_type === "percent"
    ? subtotal * (discountValue / 100)
    : discountValue;
  const grandTotal = Math.max(0, subtotal - discountTotal);

  const saleTotal = budget?.sale_total == null ? null : Number(budget.sale_total);
  const updated = await pool.query(
    `UPDATE arch_budgets
     SET subtotal_material = $2, subtotal_labor = $3, subtotal = $4,
         discount_total = $5, grand_total = $6, updated_at = now()
     WHERE id = $1 RETURNING *`,
    [budgetId, subtotalMaterial, subtotalLabor, subtotal, discountTotal, grandTotal],
  );

  if (saleTotal != null && saleTotal >= 0) {
    await pool.query(
      `UPDATE arch_budget_items
          SET sale_total = CASE
            WHEN $2::numeric > 0 THEN ROUND(($3::numeric * total::numeric / $2::numeric), 2)
            ELSE 0
          END,
          updated_at = now()
        WHERE budget_id = $1 AND deleted_at IS NULL`,
      [budgetId, subtotal, saleTotal],
    );
  } else {
    await pool.query(
      `UPDATE arch_budget_items SET sale_total = NULL, updated_at = now()
        WHERE budget_id = $1 AND deleted_at IS NULL`,
      [budgetId],
    );
  }

  const refreshedItems = await pool.query(
    `SELECT * FROM arch_budget_items WHERE budget_id = $1 AND deleted_at IS NULL ORDER BY sort_order, created_at`,
    [budgetId],
  );

  return {
    budget: updated.rows[0],
    items: refreshedItems.rows,
    totals: { subtotalMaterial, subtotalLabor, subtotal, discountTotal, grandTotal },
  };
}

async function getBudgetByProject(params: { tenantId?: string | null; projectId: string }) {
  const values: unknown[] = [params.projectId];
  let where = `project_id = $1 AND deleted_at IS NULL`;
  if (params.tenantId) {
    values.push(params.tenantId);
    where += ` AND tenant_id = $${values.length}`;
  }

  const result = await pool.query(
    `SELECT * FROM arch_budgets WHERE ${where} ORDER BY created_at DESC LIMIT 1`,
    values,
  );

  const budget = result.rows[0] ?? null;
  if (!budget) {
    return { budget: null, items: [], totals: { subtotalMaterial: 0, subtotalLabor: 0, subtotal: 0, discountTotal: 0, grandTotal: 0 } };
  }

  return recalculateBudget(budget.id);
}

async function createBudget(tId: string | null, payload: BudgetPayload) {
  const id = crypto.randomUUID();

  const result = await pool.query(
    `INSERT INTO arch_budgets (
      id, tenant_id, project_id, ambiente_id, render_id,
      title, client_name, status, version,
      discount_type, discount_value, discount_total,
      subtotal_material, subtotal_labor, subtotal, grand_total,
      sale_total, sale_source,
      notes, client_notes, internal_notes, created_at, updated_at
    ) VALUES (
      $1,$2,$3,$4,$5,
      $6,$7,$8,$9,
      $10,$11,0,
      0,0,0,0,
      $12,$13,
      $14,$15,$16,now(),now()
    ) RETURNING *`,
    [
      id, tId, payload.projectId, payload.ambienteId ?? null, payload.renderId ?? null,
      payload.title, payload.clientName ?? null, payload.status ?? "draft", 1,
      payload.discountType ?? "fixed", Number(payload.discountValue ?? 0),
      payload.saleTotal == null ? null : Number(payload.saleTotal), payload.saleSource ?? "manual",
      payload.notes ?? null, payload.clientNotes ?? null, payload.internalNotes ?? null,
    ],
  );

  return { budget: result.rows[0], items: [], totals: { subtotalMaterial: 0, subtotalLabor: 0, subtotal: 0, discountTotal: 0, grandTotal: 0 } };
}

async function updateBudget(id: string, tId: string | null, payload: Partial<BudgetPayload>) {
  const allowed: Record<string, string> = {
    title: "title", clientName: "client_name", status: "status",
    discountType: "discount_type", discountValue: "discount_value",
    saleTotal: "sale_total", saleSource: "sale_source",
    notes: "notes", clientNotes: "client_notes", internalNotes: "internal_notes",
  };

  const sets: string[] = [];
  const values: unknown[] = [];

  for (const [key, col] of Object.entries(allowed)) {
    if ((payload as Record<string, unknown>)[key] === undefined) continue;
    values.push((payload as Record<string, unknown>)[key]);
    sets.push(`${col} = $${values.length}`);
  }

  if (sets.length === 0) return null;

  values.push(new Date());
  sets.push(`updated_at = $${values.length}`);
  values.push(id);
  let where = `id = $${values.length}`;
  if (tId) {
    values.push(tId);
    where += ` AND tenant_id = $${values.length}`;
  }

  const result = await pool.query(
    `UPDATE arch_budgets SET ${sets.join(", ")} WHERE ${where} RETURNING *`,
    values,
  );

  if (!result.rows[0]) return null;
  return recalculateBudget(result.rows[0].id);
}

async function createBudgetItem(tId: string | null, payload: BudgetItemPayload) {
  const t = itemTotals(payload);
  const id = crypto.randomUUID();

  const result = await pool.query(
    `INSERT INTO arch_budget_items (
      id, tenant_id, budget_id, spec_object_id, project_id, ambiente_id, render_id,
      item, description, type, quantity, unit,
      material_value, labor_value, unit_total, total_material, total_labor, total,
      supplier_name, manufacturer_name, product_name, material_name, catalog_code,
      composition_id, composition_code,
      visible_to_client, sort_order, created_at, updated_at
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,
      $8,$9,$10,$11,$12,
      $13,$14,$15,$16,$17,$18,
      $19,$20,$21,$22,$23,
      $24,$25,
      $26,$27,now(),now()
    ) RETURNING *`,
    [
      id, tId, payload.budgetId, payload.specObjectId ?? null, payload.projectId,
      payload.ambienteId ?? null, payload.renderId ?? null,
      payload.item, payload.description ?? null, payload.type ?? "product",
      Number(payload.quantity ?? 1), payload.unit ?? "un",
      Number(payload.materialValue ?? 0), Number(payload.laborValue ?? 0),
      t.unitTotal, t.totalMaterial, t.totalLabor, t.total,
      payload.supplierName ?? null, payload.manufacturerName ?? null,
      payload.productName ?? null, payload.materialName ?? null, payload.catalogCode ?? null,
      payload.compositionId ?? null, payload.compositionCode ?? null,
      payload.visibleToClient ?? true, Number(payload.sortOrder ?? 0),
    ],
  );

  await recalculateBudget(payload.budgetId);
  return result.rows[0];
}

async function updateBudgetItem(id: string, tId: string | null, payload: Partial<BudgetItemPayload>) {
  const currentValues: unknown[] = [id];
  let currentWhere = `id = $1`;
  if (tId) {
    currentValues.push(tId);
    currentWhere += ` AND tenant_id = $2`;
  }
  const currentResult = await pool.query(`SELECT * FROM arch_budget_items WHERE ${currentWhere}`, currentValues);
  const current = currentResult.rows[0];
  if (!current) return null;

  const merged = {
    quantity: payload.quantity ?? Number(current.quantity),
    materialValue: payload.materialValue ?? Number(current.material_value),
    laborValue: payload.laborValue ?? Number(current.labor_value),
  };
  const t = itemTotals(merged);

  const allowed: Record<string, string> = {
    item: "item", description: "description", type: "type",
    quantity: "quantity", unit: "unit",
    materialValue: "material_value", laborValue: "labor_value",
    supplierName: "supplier_name", manufacturerName: "manufacturer_name",
    productName: "product_name", materialName: "material_name", catalogCode: "catalog_code",
    compositionId: "composition_id", compositionCode: "composition_code",
    visibleToClient: "visible_to_client", sortOrder: "sort_order",
  };

  const sets: string[] = [];
  const values: unknown[] = [];

  for (const [key, col] of Object.entries(allowed)) {
    if ((payload as Record<string, unknown>)[key] === undefined) continue;
    values.push((payload as Record<string, unknown>)[key]);
    sets.push(`${col} = $${values.length}`);
  }

  values.push(t.unitTotal); sets.push(`unit_total = $${values.length}`);
  values.push(t.totalMaterial); sets.push(`total_material = $${values.length}`);
  values.push(t.totalLabor); sets.push(`total_labor = $${values.length}`);
  values.push(t.total); sets.push(`total = $${values.length}`);
  values.push(new Date()); sets.push(`updated_at = $${values.length}`);
  values.push(id);
  let where = `id = $${values.length}`;
  if (tId) {
    values.push(tId);
    where += ` AND tenant_id = $${values.length}`;
  }

  const result = await pool.query(
    `UPDATE arch_budget_items SET ${sets.join(", ")} WHERE ${where} RETURNING *`,
    values,
  );

  await recalculateBudget(current.budget_id);
  return result.rows[0] ?? null;
}

async function deleteBudgetItem(id: string, tId: string | null) {
  const values: unknown[] = [id];
  let where = `id = $1`;
  if (tId) {
    values.push(tId);
    where += ` AND tenant_id = $2`;
  }

  const currentResult = await pool.query(`SELECT * FROM arch_budget_items WHERE ${where}`, values);
  const current = currentResult.rows[0];
  if (!current) return false;

  await pool.query(`UPDATE arch_budget_items SET deleted_at = now() WHERE ${where}`, values);
  await recalculateBudget(current.budget_id);
  return true;
}

async function createBudgetFromSpecObjects(tId: string | null, payload: {
  projectId: string;
  ambienteId?: string | null;
  renderId?: string | null;
  title: string;
  clientName?: string | null;
  specObjectIds?: string[];
}) {
  const created = await createBudget(tId, {
    projectId: payload.projectId,
    ambienteId: payload.ambienteId ?? null,
    renderId: payload.renderId ?? null,
    title: payload.title,
    clientName: payload.clientName ?? null,
    status: "draft",
    discountType: "fixed",
    discountValue: 0,
  });

  const budget = created.budget;
  const values: unknown[] = [payload.projectId];
  let where = `project_id = $1 AND status != 'archived'`;
  if (tId) {
    values.push(tId);
    where += ` AND tenant_id = $${values.length}`;
  }
  if (payload.specObjectIds?.length) {
    values.push(payload.specObjectIds);
    where += ` AND id = ANY($${values.length})`;
  }

  const specResult = await pool.query(
    `SELECT * FROM arch_spec_objects WHERE ${where} ORDER BY created_at ASC`,
    values,
  );

  for (const spec of specResult.rows) {
    await createBudgetItem(tId, {
      budgetId: budget.id,
      specObjectId: spec.id,
      projectId: spec.project_id,
      ambienteId: spec.ambiente_id,
      renderId: spec.render_id,
      item: spec.name,
      description: spec.description,
      type: "product",
      quantity: Number(spec.quantity ?? 1),
      unit: spec.unit ?? "un",
      materialValue: Number(spec.material_value ?? 0),
      laborValue: Number(spec.labor_value ?? 0),
      supplierName: spec.supplier_name,
      manufacturerName: spec.manufacturer_name,
      productName: spec.product_name,
      materialName: spec.material_name,
      catalogCode: spec.catalog_code,
      visibleToClient: true,
      sortOrder: 0,
    });
  }

  return recalculateBudget(budget.id);
}

// ─── Router ───────────────────────────────────────────────────────────────────
const archBudgetEngineRouter = Router();

// ─── Conciliação com o orçamento legado (ARQ-001/003/020) ──────────────────
archBudgetEngineRouter.get("/arch/orcamento/legacy-reconciliation", async (req, res, next) => {
  try {
    const tid = tenantId(req);
    if (!tid) { res.status(400).json({ error: "Tenant não identificado." }); return; }
    res.json({ projects: await legacyBudgetReconciliation(tid) });
  } catch (err) {
    logger.error({ err }, "arch/orcamento legacy-reconciliation error");
    next(err);
  }
});

archBudgetEngineRouter.post("/arch/orcamento/migrate-legacy", async (req, res, next) => {
  try {
    const tid = tenantId(req);
    if (!tid) { res.status(400).json({ error: "Tenant não identificado." }); return; }
    const projectId = typeof req.body?.projectId === "string" ? req.body.projectId.trim() : "";

    if (projectId) {
      const result = await migrateLegacyBudgetForProject(tid, projectId);
      const status = result.status === "not_found" ? 404 : 200;
      res.status(status).json(result);
      return;
    }

    // Sem projectId: concilia todos os projetos do tenant que têm item legado.
    const projects = await pool.query(
      `SELECT DISTINCT i.projeto_id
         FROM arch_orcamento_itens i
         JOIN arch_projetos p ON p.id = i.projeto_id
        WHERE p.tenant_id = $1
        ORDER BY i.projeto_id
        LIMIT 200`,
      [tid],
    );
    const results = [];
    for (const row of projects.rows) {
      results.push(await migrateLegacyBudgetForProject(tid, row.projeto_id));
    }
    res.json({
      projects: results.length,
      migrated: results.filter(r => r.status === "migrated").length,
      alreadyMigrated: results.filter(r => r.status === "already_migrated").length,
      withoutLegacyItems: results.filter(r => r.status === "no_legacy_items").length,
      results,
    });
  } catch (err) {
    logger.error({ err }, "arch/orcamento migrate-legacy error");
    next(err);
  }
});

archBudgetEngineRouter.get("/arch/orcamento", async (req, res, next) => {
  try {
    const projectId = String(req.query["projectId"] ?? "");
    if (!projectId) { res.status(400).json({ error: "projectId é obrigatório" }); return; }
    const result = await getBudgetByProject({ tenantId: tenantId(req), projectId });
    res.json(result);
  } catch (err) {
    logger.error({ err }, "arch/orcamento GET error");
    next(err);
  }
});

archBudgetEngineRouter.post("/arch/orcamento", async (req, res, next) => {
  try {
    const result = await createBudget(tenantId(req), req.body as BudgetPayload);
    res.status(201).json(result);
  } catch (err) {
    logger.error({ err }, "arch/orcamento POST error");
    next(err);
  }
});

archBudgetEngineRouter.post("/arch/orcamento/from-spec-objects", async (req, res, next) => {
  try {
    const result = await createBudgetFromSpecObjects(tenantId(req), req.body);
    res.status(201).json(result);
  } catch (err) {
    logger.error({ err }, "arch/orcamento/from-spec-objects error");
    next(err);
  }
});

archBudgetEngineRouter.patch("/arch/orcamento/budget/:id", async (req, res, next) => {
  try {
    const result = await updateBudget(req.params["id"]!, tenantId(req), req.body as Partial<BudgetPayload>);
    if (!result) { res.status(404).json({ error: "Orçamento não encontrado" }); return; }
    res.json(result);
  } catch (err) {
    logger.error({ err }, "arch/orcamento PATCH error");
    next(err);
  }
});

archBudgetEngineRouter.post("/arch/orcamento/:id/items", async (req, res, next) => {
  try {
    const item = await createBudgetItem(tenantId(req), {
      ...req.body,
      budgetId: req.params["id"]!,
    } as BudgetItemPayload);
    res.status(201).json({ item });
  } catch (err) {
    logger.error({ err }, "arch/orcamento/:id/items POST error");
    next(err);
  }
});

archBudgetEngineRouter.patch("/arch/orcamento/items/:id", async (req, res, next) => {
  try {
    const item = await updateBudgetItem(req.params["id"]!, tenantId(req), req.body as Partial<BudgetItemPayload>);
    if (!item) { res.status(404).json({ error: "Item não encontrado" }); return; }
    res.json({ item });
  } catch (err) {
    logger.error({ err }, "arch/orcamento/items PATCH error");
    next(err);
  }
});

archBudgetEngineRouter.delete("/arch/orcamento/items/:id", async (req, res, next) => {
  try {
    const ok = await deleteBudgetItem(req.params["id"]!, tenantId(req));
    res.json({ ok });
  } catch (err) {
    logger.error({ err }, "arch/orcamento/items DELETE error");
    next(err);
  }
});

// ─── Ponte especificação legada → motor persistido (ARQ-011) ───────────────
// Adaptado do PR #3957: garante um único orçamento por projeto, cria/reutiliza
// o SpecObject de origem e evita duplicar item já importado.
archBudgetEngineRouter.post("/arch/orcamento/from-legacy-specification", async (req, res, next) => {
  try {
    const tid = tenantId(req);
    if (!tid) { res.status(400).json({ error: "Tenant não identificado." }); return; }
    const specificationId = String(req.body?.specificationId ?? "").trim();
    const requestedIds = Array.isArray(req.body?.itemIds)
      ? [...new Set(req.body.itemIds.filter((id: unknown): id is string => typeof id === "string" && id.trim()))]
      : [];
    if (!specificationId || !requestedIds.length) {
      res.status(400).json({ error: "Especificação e itens confirmados são obrigatórios." });
      return;
    }

    const specResult = await pool.query(
      `SELECT id, tenant_id, projeto_id, render_id FROM arch_specifications
        WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
      [specificationId, tid],
    );
    const spec = specResult.rows[0];
    if (!spec) { res.status(404).json({ error: "Especificação não encontrada neste tenant." }); return; }

    const projectResult = await pool.query(
      `SELECT titulo, cliente_nome FROM arch_projetos WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
      [spec.projeto_id, tid],
    );
    if (!projectResult.rows[0]) { res.status(404).json({ error: "Projeto da especificação não encontrado neste tenant." }); return; }

    const itemsResult = await pool.query(
      `SELECT i.*, c.nome AS catalog_name, c.fornecedor AS catalog_supplier,
              c.preco_base AS catalog_price, c.unidade AS catalog_unit
         FROM arch_spec_items i
         LEFT JOIN arch_catalogo c ON c.id = i.catalogo_item_id AND c.tenant_id = $2
        WHERE i.specification_id = $1 AND i.id = ANY($3::text[])`,
      [specificationId, tid, requestedIds],
    );
    const selected = itemsResult.rows;
    if (selected.length !== requestedIds.length) {
      res.status(400).json({ error: "Há itens que não pertencem a esta especificação." });
      return;
    }

    const statusesResult = await pool.query(
      `SELECT status FROM arch_spec_items WHERE specification_id = $1`,
      [specificationId],
    );
    const pending = statusesResult.rows.filter((item: any) => item.status === "pendente").length;
    const references = statusesResult.rows.filter((item: any) => item.status === "nao_especificado").length;

    const sendable = selected.filter((item: any) => item.status === "especificado");
    if (!sendable.length) {
      res.status(422).json({ error: "Confirme a especificação antes de incluir itens no orçamento." });
      return;
    }

    const existingBudget = await pool.query(
      `SELECT * FROM arch_budgets
        WHERE project_id = $1 AND tenant_id = $2 AND deleted_at IS NULL
          AND status <> ALL($3::text[])
        ORDER BY created_at DESC LIMIT 1`,
      [spec.projeto_id, tid, ["approved", "rejected", "archived"]],
    );
    const ensured = existingBudget.rows[0]
      ? { budget: existingBudget.rows[0] }
      : await createBudget(tid, {
          projectId: spec.projeto_id,
          renderId: spec.render_id ?? null,
          title: projectResult.rows[0]?.titulo ? `Orçamento — ${projectResult.rows[0].titulo}` : "Orçamento do projeto",
          clientName: projectResult.rows[0]?.cliente_nome ?? null,
          status: "draft",
          discountType: "fixed",
          discountValue: 0,
        });

    let created = 0;
    for (const source of sendable) {
      const sourceObjectId = `legacy-spec-item:${source.id}`;
      const existingObject = await pool.query(
        `SELECT id FROM arch_spec_objects
          WHERE tenant_id = $1 AND project_id = $2 AND source_type = $3 AND source_object_id = $4
          LIMIT 1`,
        [tid, spec.projeto_id, "legacy_ai_specification", sourceObjectId],
      );
      const quantity = Number(source.quantidade ?? 1);
      const price = Number(source.catalog_price ?? source.override_preco ?? 0);
      const itemName = source.catalog_name ?? source.override_nome ?? source.descricao;
      const technicalDescription = [source.descricao, source.modelo, source.material, source.acabamento, source.cor]
        .filter(Boolean).join(" · ");
      const itemDescription = [technicalDescription, price > 0 ? null : "PREÇO PENDENTE DE COTAÇÃO"]
        .filter(Boolean).join(" · ") || null;

      let specObjectId = existingObject.rows[0]?.id as string | undefined;
      if (!specObjectId) {
        specObjectId = crypto.randomUUID();
        await pool.query(
          `INSERT INTO arch_spec_objects (
             id, tenant_id, project_id, render_id, source_object_id, source_type,
             name, description, category, quantity, unit, product_name, material_name,
             manufacturer_name, supplier_name, material_value, labor_value, total_value,
             notes, status, created_at, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,0,$17,$18,$19,now(),now())`,
          [
            specObjectId, tid, spec.projeto_id, spec.render_id ?? null, sourceObjectId,
            "legacy_ai_specification", itemName, itemDescription, source.categoria,
            quantity, source.catalog_unit ?? source.unidade_quantificacao ?? "un",
            source.modelo ?? itemName, source.material ?? null, source.fabricante ?? null,
            source.catalog_supplier ?? source.override_fornecedor ?? null, price, quantity * price,
            `Importado da especificação ${specificationId}; conferir preço e medidas antes de apresentar ao cliente.`,
            "specified",
          ],
        );
      }

      const previous = await pool.query(
        `SELECT id FROM arch_budget_items
          WHERE budget_id = $1 AND spec_object_id = $2 AND tenant_id = $3 AND deleted_at IS NULL
          LIMIT 1`,
        [ensured.budget.id, specObjectId, tid],
      );
      if (!previous.rows[0]) {
        await createBudgetItem(tid, {
          budgetId: ensured.budget.id,
          specObjectId,
          projectId: spec.projeto_id,
          renderId: spec.render_id ?? null,
          item: itemName,
          description: itemDescription,
          type: "product",
          quantity,
          unit: source.catalog_unit ?? source.unidade_quantificacao ?? "un",
          materialValue: price,
          laborValue: 0,
          supplierName: source.catalog_supplier ?? source.override_fornecedor ?? null,
          manufacturerName: source.fabricante ?? null,
          productName: source.modelo ?? itemName,
          materialName: source.material ?? null,
          catalogCode: source.sku ?? source.codigo ?? null,
        });
        created += 1;
      }
    }

    await pool.query(
      `UPDATE arch_specifications SET status = $3, updated_at = now() WHERE id = $1 AND tenant_id = $2`,
      [specificationId, tid, pending ? "enviado_orcamento_parcial" : "enviado_orcamento"],
    );
    const budgetResult = await recalculateBudget(ensured.budget.id);
    res.status(201).json({
      success: true,
      budgetId: ensured.budget.id,
      itensCriados: created,
      pendentes: pending,
      referencias: references,
      budget: budgetResult,
    });
  } catch (err) {
    logger.error({ err }, "arch/orcamento/from-legacy-specification error");
    next(err);
  }
});

export default archBudgetEngineRouter;
