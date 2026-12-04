import { Router } from "express";
import { and, eq, sql } from "drizzle-orm";
import { db, arqdorWorkspaceMembersTable, arqdorWorkspaceMemberAuditTable, arqdorWorkspaceProjectsTable, usersTable } from "@workspace/db";
import { authenticate, requireRole } from "../middlewares/auth.js";
import { resolveBackfillOwner, selectBackfillCandidates } from "../lib/arqdor-membership-backfill.js";
import { withTenantTx } from "../lib/tenant-context.js";

/**
 * MULTI-07 management pilot. OFF by default.
 * Only tenant admins can grant/revoke editor/viewer memberships.
 * Owner creation/transfer is intentionally excluded until verified provenance.
 */
const router = Router();

/**
 * ARQ-009 — cobertura de ACL por projeto.
 *
 * Ferramenta operacional para preparar a ativação da flag: mostra quais
 * projetos não têm nenhum membro e permite atribuir um owner explícito em lote.
 * Nunca escolhe owner sozinho; exige `confirm: true` e usuário do tenant.
 * Não fica atrás de ARQDOR_PROJECT_ACL_ENABLED porque precisa rodar ANTES de ligar.
 */
router.get("/arqdor/projects/membership-coverage", authenticate, requireRole("super_admin", "tenant_admin"), async (req, res) => {
  const tenantId = req.user!.tenantId;
  if (!tenantId || (req.user!.accessScope && req.user!.accessScope !== "tenant") || req.user!.actorType === "ai" || req.user!.actorType === "system") {
    return res.status(403).json({ error: "Acesso negado." });
  }
  try {
    const [projects, members] = await withTenantTx(tenantId, (tx) => Promise.all([
      tx.select({ id: arqdorWorkspaceProjectsTable.id, updatedAt: arqdorWorkspaceProjectsTable.updatedAt })
        .from(arqdorWorkspaceProjectsTable)
        .where(eq(arqdorWorkspaceProjectsTable.tenantId, tenantId)),
      tx.select({ projectId: arqdorWorkspaceMembersTable.projectId, permission: arqdorWorkspaceMembersTable.permission })
        .from(arqdorWorkspaceMembersTable)
        .where(eq(arqdorWorkspaceMembersTable.tenantId, tenantId)),
    ]));
    const withMembers = new Set(members.map(row => row.projectId));
    const withoutMembers = projects.filter(row => !withMembers.has(row.id));
    const owners = new Set(members.filter(row => row.permission === "owner").map(row => row.projectId));
    res.setHeader("Cache-Control", "no-store");
    return res.json({
      tenantId,
      totals: {
        projects: projects.length,
        projectsWithMembers: projects.length - withoutMembers.length,
        projectsWithoutMembers: withoutMembers.length,
        projectsWithoutOwner: projects.filter(row => !owners.has(row.id)).length,
      },
      projectsWithoutMembers: withoutMembers.map(row => ({ id: row.id, updatedAt: row.updatedAt })),
    });
  } catch {
    return res.status(503).json({ error: "Não foi possível calcular a cobertura de ACL." });
  }
});

router.post("/arqdor/projects/membership-backfill", authenticate, requireRole("super_admin", "tenant_admin"), async (req, res) => {
  const tenantId = req.user!.tenantId;
  const actorId = req.user!.sub;
  if (!tenantId || !actorId || (req.user!.accessScope && req.user!.accessScope !== "tenant") || req.user!.actorType === "ai" || req.user!.actorType === "system") {
    return res.status(403).json({ error: "Acesso negado." });
  }
  let userId = typeof req.body?.userId === "string" ? req.body.userId.trim() : "";
  const projectIds = Array.isArray(req.body?.projectIds)
    ? req.body.projectIds.filter((id: unknown): id is string => typeof id === "string" && id.trim().length > 0).slice(0, 500)
    : null;
  const confirm = req.body?.confirm === true;

  try {
    // Sem userId, só resolve automaticamente quando existe exatamente UM
    // tenant_admin ativo no tenant. Caso contrário, exige escolha explícita.
    if (!userId) {
      const admins = await withTenantTx(tenantId, (tx) => tx.select({ id: usersTable.id }).from(usersTable)
        .where(and(
          eq(usersTable.tenantId, tenantId),
          eq(usersTable.active, true),
          eq(usersTable.platformRole, "tenant_admin"),
        )));
      const resolution = resolveBackfillOwner(null, admins.map(row => row.id));
      if (!resolution.ok) {
        return res.status(422).json({
          error: resolution.reason,
          message: resolution.activeTenantAdmins === 0
            ? "Nenhum tenant_admin ativo; informe userId explicitamente."
            : "Há mais de um tenant_admin ativo; informe userId explicitamente.",
          activeTenantAdmins: resolution.activeTenantAdmins,
        });
      }
      userId = resolution.userId;
    }

    const [target] = await withTenantTx(tenantId, (tx) => tx.select({ id: usersTable.id }).from(usersTable)
      .where(and(eq(usersTable.id, userId), eq(usersTable.tenantId, tenantId), eq(usersTable.active, true)))
      .limit(1));
    if (!target) return res.status(422).json({ error: "Usuário inválido ou inativo neste tenant." });

    const result = await withTenantTx(tenantId, async tx => {
      const projects = await tx.select({ id: arqdorWorkspaceProjectsTable.id })
        .from(arqdorWorkspaceProjectsTable)
        .where(eq(arqdorWorkspaceProjectsTable.tenantId, tenantId));
      const members = await tx.select({ projectId: arqdorWorkspaceMembersTable.projectId })
        .from(arqdorWorkspaceMembersTable)
        .where(eq(arqdorWorkspaceMembersTable.tenantId, tenantId));
      const candidateIds = selectBackfillCandidates({
        projectIds: projects.map(row => row.id),
        occupiedProjectIds: members.map(row => row.projectId),
        allowedProjectIds: projectIds,
      });
      const candidates = projects.filter(row => candidateIds.includes(row.id));

      if (!confirm) return { dryRun: true as const, candidates: candidates.map(row => row.id) };

      for (const project of candidates) {
        await tx.insert(arqdorWorkspaceMembersTable)
          .values({ tenantId, projectId: project.id, userId, permission: "owner" })
          .onConflictDoNothing();
        await tx.insert(arqdorWorkspaceMemberAuditTable).values({
          tenantId,
          projectId: project.id,
          actorUserId: actorId,
          targetUserId: userId,
          action: "grant",
          previousPermission: null,
          nextPermission: "owner",
        });
      }
      return { dryRun: false as const, applied: candidates.length, projectIds: candidates.map(row => row.id) };
    });

    return res.json({ tenantId, userId, ...result });
  } catch {
    return res.status(503).json({ error: "Não foi possível executar o backfill de ACL." });
  }
});
router.use("/arqdor/projects/:id/members", authenticate, requireRole("super_admin", "tenant_admin"), (req, res, next) => {
  if (process.env.ARQDOR_PROJECT_ACL_ENABLED !== "true") return res.status(404).json({ error: "Recurso indisponível." });
  const actor = req.user;
  if (!actor?.sub || !actor.tenantId ||
      (actor.accessScope && actor.accessScope !== "tenant") ||
      (actor.actorType && actor.actorType !== "human")) return res.status(403).json({ error: "Acesso negado." });
  next();
});
router.get("/arqdor/projects/:id/members", async (req, res) => {
  const tenantId = req.user!.tenantId, projectId = String(req.params.id || "");
  if (!projectId.trim()) return res.status(400).json({ error: "Projeto inválido." });
  try {
    const consulta = await withTenantTx(tenantId, async (tx) => {
      const [project] = await tx.select({ id: arqdorWorkspaceProjectsTable.id }).from(arqdorWorkspaceProjectsTable)
        .where(and(eq(arqdorWorkspaceProjectsTable.tenantId, tenantId), eq(arqdorWorkspaceProjectsTable.id, projectId))).limit(1);
      if (!project) return null;
      const members = await tx.select({ userId: arqdorWorkspaceMembersTable.userId, permission: arqdorWorkspaceMembersTable.permission })
        .from(arqdorWorkspaceMembersTable)
        .where(and(eq(arqdorWorkspaceMembersTable.tenantId, tenantId), eq(arqdorWorkspaceMembersTable.projectId, projectId)));
      return { members };
    });
    if (!consulta) return res.status(404).json({ error: "Projeto não encontrado." });
    const members = consulta.members;
    res.setHeader("Cache-Control", "no-store");
    return res.json({ projectId, members });
  } catch { return res.status(503).json({ error: "Não foi possível consultar colaboradores." }); }
});
router.put("/arqdor/projects/:id/members/:userId", async (req, res) => {
  const tenantId = req.user!.tenantId, projectId = String(req.params.id || ""), userId = String(req.params.userId || "");
  const permission: "editor" | "viewer" | undefined = req.body?.permission === "editor" ? "editor" : req.body?.permission === "viewer" ? "viewer" : undefined;
  if (!projectId.trim() || !userId.trim() || !["editor", "viewer"].includes(permission))
    return res.status(400).json({ error: "Usuário ou permissão inválidos." });
  try {
    const result = await withTenantTx(tenantId, async tx => {
      const [project] = await tx.select({ id: arqdorWorkspaceProjectsTable.id }).from(arqdorWorkspaceProjectsTable)
        .where(and(eq(arqdorWorkspaceProjectsTable.tenantId, tenantId), eq(arqdorWorkspaceProjectsTable.id, projectId))).for("update");
      if (!project) return "not-found" as const;
      const [user] = await tx.select({ id: usersTable.id }).from(usersTable)
        .where(and(eq(usersTable.id, userId), eq(usersTable.tenantId, tenantId), eq(usersTable.active, true))).limit(1);
      if (!user) return "invalid-user" as const;
      const [existing] = await tx.select({ permission: arqdorWorkspaceMembersTable.permission }).from(arqdorWorkspaceMembersTable)
        .where(and(eq(arqdorWorkspaceMembersTable.tenantId, tenantId), eq(arqdorWorkspaceMembersTable.projectId, projectId), eq(arqdorWorkspaceMembersTable.userId, userId))).limit(1);
      if (existing?.permission === "owner") return "owner-immutable" as const;
      const changed = await tx.insert(arqdorWorkspaceMembersTable).values({ tenantId, projectId, userId, permission })
        .onConflictDoUpdate({
          target: [arqdorWorkspaceMembersTable.tenantId, arqdorWorkspaceMembersTable.projectId, arqdorWorkspaceMembersTable.userId],
          set: { permission },
          // Guard the owner role in SQL against concurrent owner assignment.
          setWhere: sql`${arqdorWorkspaceMembersTable.permission} <> 'owner'`,
        }).returning({ userId: arqdorWorkspaceMembersTable.userId });
      if (!changed.length) return "owner-immutable" as const;
      await tx.insert(arqdorWorkspaceMemberAuditTable).values({
        tenantId, projectId, actorUserId: req.user!.sub, targetUserId: userId,
        action: existing ? "change" : "grant",
        previousPermission: existing?.permission ?? null, nextPermission: permission,
      });
      return "ok" as const;
    });
    if (result !== "ok") return res.status(result === "not-found" ? 404 : result === "owner-immutable" ? 409 : 422).json({ error: result });
    return res.json({ projectId, userId, permission });
  } catch { return res.status(503).json({ error: "Não foi possível atualizar colaborador." }); }
});
router.delete("/arqdor/projects/:id/members/:userId", async (req, res) => {
  const tenantId = req.user!.tenantId, projectId = String(req.params.id || ""), userId = String(req.params.userId || "");
  if (!projectId.trim() || !userId.trim()) return res.status(400).json({ error: "Projeto ou usuário inválido." });
  try {
    // Atomic guard: owners can never be deleted by this route, including under concurrency.
    const removed = await withTenantTx(tenantId, async tx => {
      const [project] = await tx.select({ id: arqdorWorkspaceProjectsTable.id }).from(arqdorWorkspaceProjectsTable)
        .where(and(eq(arqdorWorkspaceProjectsTable.tenantId, tenantId), eq(arqdorWorkspaceProjectsTable.id, projectId))).for("update");
      if (!project) return [];
      const deleted = await tx.delete(arqdorWorkspaceMembersTable).where(and(
        eq(arqdorWorkspaceMembersTable.tenantId, tenantId),
        eq(arqdorWorkspaceMembersTable.projectId, projectId),
        eq(arqdorWorkspaceMembersTable.userId, userId),
        sql`${arqdorWorkspaceMembersTable.permission} <> 'owner'`,
      )).returning({ userId: arqdorWorkspaceMembersTable.userId, previousPermission: arqdorWorkspaceMembersTable.permission });
      if (!deleted.length) return deleted;
      await tx.insert(arqdorWorkspaceMemberAuditTable).values({
        tenantId, projectId, actorUserId: req.user!.sub, targetUserId: userId,
        action: "revoke", previousPermission: deleted[0]!.previousPermission, nextPermission: null,
      });
      return deleted;
    });
    if (!removed.length) return res.status(409).json({ error: "Nenhum colaborador removido; proprietário protegido ou vínculo ausente." });
    return res.json({ projectId, userId, revoked: true });
  } catch { return res.status(503).json({ error: "Não foi possível revogar acesso." }); }
});
export default router;
