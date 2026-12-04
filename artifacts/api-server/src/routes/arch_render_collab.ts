import crypto from "node:crypto";
import { Router } from "express";
import { logger } from "../lib/logger";
import { withTenantClient } from "../lib/tenant-context";

/**
 * P1 — auditoria Arqdor 03/12/2026 (ARQ-018).
 *
 * Storyboard e comentários do Render Studio persistidos por tenant/projeto.
 * Somente ator humano do próprio tenant; comentário é atribuído ao usuário
 * autenticado (nome não vem do body).
 */
const router = Router();

function tenantId(req: any): string | null {
  return req?.user?.tenantId ?? null;
}

function humanTenantActor(req: any): boolean {
  const user = req?.user;
  if (!user?.sub) return false;
  if (user.accessScope && user.accessScope !== "tenant") return false;
  if (user.actorType && user.actorType !== "human") return false;
  return true;
}

async function projectBelongsToTenant(projectId: string, tenantId: string): Promise<boolean> {
  return withTenantClient(tenantId, async (client) => {
    const found = await client.query(
      `SELECT 1 FROM arch_projetos WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
      [projectId, tenantId],
    );
    return Boolean(found.rowCount);
  });
}

router.get("/arch/render-studio/collab", async (req, res) => {
  const tid = tenantId(req);
  if (!tid || !humanTenantActor(req)) return res.status(403).json({ error: "Acesso negado." });
  const projectId = typeof req.query.projectId === "string" ? req.query.projectId.trim() : "";
  if (!projectId) return res.status(400).json({ error: "projectId é obrigatório." });

  try {
    if (!(await projectBelongsToTenant(projectId, tid))) {
      return res.status(404).json({ error: "Projeto não encontrado." });
    }
    const [storyboard, comments] = await withTenantClient(tid, async (client) => {
      const storyboard = await client.query(
        `SELECT version_ids FROM arq_render_storyboards
          WHERE tenant_id = $1 AND project_id = $2 LIMIT 1`,
        [tid, projectId],
      );
      const comments = await client.query(
        `SELECT id, render_id, author_name, text, created_at
           FROM arq_render_comments
          WHERE tenant_id = $1 AND project_id = $2
          ORDER BY created_at ASC
          LIMIT 500`,
        [tid, projectId],
      );
      return [storyboard, comments] as const;
    });

    const grouped: Record<string, unknown[]> = {};
    for (const row of comments.rows) {
      const key = String(row.render_id);
      (grouped[key] ??= []).push({
        id: row.id,
        text: row.text,
        author: row.author_name,
        timestamp: row.created_at,
      });
    }
    return res.json({
      storyboard: Array.isArray(storyboard.rows[0]?.version_ids) ? storyboard.rows[0].version_ids : [],
      comments: grouped,
    });
  } catch (error) {
    logger.error({ err: error }, "arch/render-studio/collab GET error");
    return res.status(503).json({ error: "Não foi possível carregar o storyboard agora." });
  }
});

router.put("/arch/render-studio/storyboard", async (req, res) => {
  const tid = tenantId(req);
  if (!tid || !humanTenantActor(req)) return res.status(403).json({ error: "Acesso negado." });
  const projectId = typeof req.body?.projectId === "string" ? req.body.projectId.trim() : "";
  const versionIds = Array.isArray(req.body?.versionIds)
    ? req.body.versionIds.filter((id: unknown): id is string => typeof id === "string" && id.length > 0).slice(0, 100)
    : null;
  if (!projectId || !versionIds) {
    return res.status(400).json({ error: "projectId e versionIds são obrigatórios." });
  }

  try {
    if (!(await projectBelongsToTenant(projectId, tid))) {
      return res.status(404).json({ error: "Projeto não encontrado." });
    }
    await withTenantClient(tid, (client) => client.query(
      `INSERT INTO arq_render_storyboards (id, tenant_id, project_id, version_ids, updated_by, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, now())
       ON CONFLICT (tenant_id, project_id)
       DO UPDATE SET version_ids = EXCLUDED.version_ids,
                     updated_by = EXCLUDED.updated_by,
                     updated_at = now()`,
      [crypto.randomUUID(), tid, projectId, JSON.stringify(versionIds), req.user?.sub ?? null],
    ));
    return res.json({ ok: true, versionIds });
  } catch (error) {
    logger.error({ err: error }, "arch/render-studio/storyboard PUT error");
    return res.status(503).json({ error: "Não foi possível salvar o storyboard agora." });
  }
});

router.post("/arch/render-studio/comments", async (req, res) => {
  const tid = tenantId(req);
  const userId = req.user?.sub;
  if (!tid || !userId || !humanTenantActor(req)) return res.status(403).json({ error: "Acesso negado." });
  const projectId = typeof req.body?.projectId === "string" ? req.body.projectId.trim() : "";
  const renderId = typeof req.body?.renderId === "string" ? req.body.renderId.trim() : "";
  const text = typeof req.body?.text === "string" ? req.body.text.trim().slice(0, 2000) : "";
  if (!projectId || !renderId || !text) {
    return res.status(400).json({ error: "projectId, renderId e text são obrigatórios." });
  }

  try {
    if (!(await projectBelongsToTenant(projectId, tid))) {
      return res.status(404).json({ error: "Projeto não encontrado." });
    }
    const row = await withTenantClient(tid, async (client) => {
      const render = await client.query(
        `SELECT 1 FROM arch_ai_renders WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
        [renderId, tid],
      );
      if (!render.rowCount) return null;

      const author = await client.query(
        `SELECT name, email FROM users WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
        [userId, tid],
      );
      const authorName = String(author.rows[0]?.name ?? author.rows[0]?.email ?? "Usuário").slice(0, 120);

      const inserted = await client.query(
        `INSERT INTO arq_render_comments
           (id, tenant_id, project_id, render_id, author_user_id, author_name, text)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, text, author_name, created_at`,
        [crypto.randomUUID(), tid, projectId, renderId, userId, authorName, text],
      );
      return inserted.rows[0];
    });
    if (!row) return res.status(404).json({ error: "Render não encontrado." });
    return res.status(201).json({
      id: row.id,
      text: row.text,
      author: row.author_name,
      timestamp: row.created_at,
    });
  } catch (error) {
    logger.error({ err: error }, "arch/render-studio/comments POST error");
    return res.status(503).json({ error: "Não foi possível salvar o comentário agora." });
  }
});

router.delete("/arch/render-studio/comments/:id", async (req, res) => {
  const tid = tenantId(req);
  const userId = req.user?.sub;
  if (!tid || !userId || !humanTenantActor(req)) return res.status(403).json({ error: "Acesso negado." });

  try {
    const resultado = await withTenantClient(tid, async (client) => {
      const comment = await client.query(
        `SELECT author_user_id FROM arq_render_comments WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
        [String(req.params.id), tid],
      );
      if (!comment.rowCount) return "nao_encontrado" as const;
      const isAdmin = req.user?.platformRole === "tenant_admin" || req.user?.platformRole === "super_admin";
      if (comment.rows[0].author_user_id !== userId && !isAdmin) return "sem_permissao" as const;
      await client.query(`DELETE FROM arq_render_comments WHERE id = $1 AND tenant_id = $2`, [String(req.params.id), tid]);
      return "ok" as const;
    });
    if (resultado === "nao_encontrado") return res.status(404).json({ error: "Comentário não encontrado." });
    if (resultado === "sem_permissao") return res.status(403).json({ error: "Só o autor ou um administrador pode remover o comentário." });
    return res.json({ ok: true });
  } catch (error) {
    logger.error({ err: error }, "arch/render-studio/comments DELETE error");
    return res.status(503).json({ error: "Não foi possível remover o comentário agora." });
  }
});

export default router;
