/**
 * Resolve the authenticated scope before any business logic. The URL may
 * select another scope only for explicitly enabled platform administrators.
 * Module-level permissions, including write and actor restrictions, still apply.
 */
export function resolveRouteTenant(
  req: { user?: Express.Request["user"]; params: Record<string, unknown> },
  policy: "same-tenant" | "platform-admin" = "same-tenant",
): string | null {
  const actor = req.user;
  if (!actor?.sub) return null;
  const target = req.params.tenantId;
  if (typeof target !== "string" || !target.trim() || target !== target.trim()) return null;
  if (actor.tenantId === target) return actor.tenantId;
  if (policy === "platform-admin" && actor.platformRole === "super_admin") return target;
  return null;
}
