import { Router } from "express";
import { pool } from "@workspace/db";
import { safeConnectionTarget } from "@workspace/db/runtime-connection-string";
import { authenticate, requireRole } from "../middlewares/auth.js";

/**
 * ARQ-013 — diagnóstico somente leitura do Arqdor para operação.
 * Superadmin apenas; não retorna credenciais nem conteúdo de clientes.
 */
const router = Router();

async function tableExists(name: string): Promise<boolean> {
  const result = await pool.query(`SELECT to_regclass($1) AS reg`, [`public.${name}`]);
  return Boolean(result.rows[0]?.reg);
}

async function columnExists(table: string, column: string): Promise<boolean> {
  const result = await pool.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2 LIMIT 1`,
    [table, column],
  );
  return Boolean(result.rowCount);
}

async function countRows(table: string): Promise<number | null> {
  try {
    const result = await pool.query(`SELECT count(*)::int AS total FROM public.${table}`);
    return Number(result.rows[0]?.total ?? 0);
  } catch {
    return null;
  }
}

router.get("/arch/audit-diagnostics", authenticate, requireRole("super_admin"), async (_req, res) => {
  try {
    const [renderQueue, copilotSessions, renderCollab, aiRenders, legacyItems, budgets, budgetItems, projects, conceptDrafts] =
      await Promise.all([
        tableExists("arch_ai_renders"),
        tableExists("arq_copilot_sessions"),
        tableExists("arq_render_storyboards"),
        columnExists("arch_ai_renders", "error_code"),
        tableExists("arch_orcamento_itens"),
        tableExists("arch_budgets"),
        tableExists("arch_budget_items"),
        tableExists("arch_projetos"),
        tableExists("arch_concept_projects"),
      ]);

    const renderStatus = renderQueue
      ? (await pool.query(
          `SELECT status, count(*)::int AS total FROM public.arch_ai_renders GROUP BY status ORDER BY total DESC`,
        )).rows
      : [];

    const renderErrors = renderQueue && aiRenders
      ? (await pool.query(
          `SELECT COALESCE(error_code, 'uncategorized') AS error_code, count(*)::int AS total
             FROM public.arch_ai_renders WHERE status = 'erro'
            GROUP BY COALESCE(error_code, 'uncategorized') ORDER BY total DESC`,
        )).rows
      : [];

    const connection = safeConnectionTarget(
      process.env["APP_DATABASE_URL"] ?? process.env["DATABASE_URL"] ?? "",
    );

    res.setHeader("Cache-Control", "no-store");
    return res.json({
      generated_at: new Date().toISOString(),
      release: process.env["APP_RELEASE"] ?? process.env["GIT_COMMIT_SHA"] ?? null,
      database: connection,
      migrations: {
        render_queue_columns: aiRenders,
        copilot_sessions: copilotSessions,
        render_collab: renderCollab,
      },
      counts: {
        arch_projetos: projects ? await countRows("arch_projetos") : null,
        legacy_budget_items: legacyItems ? await countRows("arch_orcamento_itens") : null,
        budgets: budgets ? await countRows("arch_budgets") : null,
        budget_items: budgetItems ? await countRows("arch_budget_items") : null,
        concept_drafts: conceptDrafts ? await countRows("arch_concept_projects") : null,
      },
      render_queue: {
        by_status: renderStatus,
        by_error_code: renderErrors,
      },
      storage: {
        r2_configured: Boolean(process.env["R2_BUCKET"]),
        supabase_configured: Boolean(process.env["SUPABASE_URL"]),
      },
    });
  } catch {
    return res.status(503).json({ error: "Diagnóstico indisponível no momento." });
  }
});

export default router;
