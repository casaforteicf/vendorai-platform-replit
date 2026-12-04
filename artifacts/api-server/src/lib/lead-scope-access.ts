import type { Request } from "express";
import { and, eq, exists, or } from "drizzle-orm";
import {
  db,
  leadsTable,
  usersTable,
  dealsTable,
  activitiesTable,
  agentTasksTable,
} from "@workspace/db";

export function isTrustedInternalActor(req: Request): boolean {
  return req.user?.actorType === "ai" || req.user?.actorType === "system";
}

export async function canViewAllScopedData(
  req: Request,
  permission: string,
): Promise<boolean> {
  if (req.user?.platformRole === "super_admin" || isTrustedInternalActor(req)) {
    return true;
  }

  const userId = req.user?.sub;
  if (!userId) return false;

  const [user] = await db
    .select({ permissions: usersTable.permissions })
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);

  return user?.permissions?.includes(permission) === true;
}

export function leadOwnedByUserCondition(userId: string, leadIdColumn: any) {
  return exists(
    db
      .select({ id: leadsTable.id })
      .from(leadsTable)
      .where(
        and(
          eq(leadsTable.id, leadIdColumn),
          eq(leadsTable.assignedTo, userId),
        ),
      ),
  );
}

/**
 * O usuário é responsável por algum negócio deste lead? Usado para liberar a
 * leitura do cadastro a quem atende o negócio mesmo quando o lead está com
 * outro responsável (caso real Krafht: negócio da Edinara, lead do Roberto).
 */
export async function userOwnsDealForLead(
  userId: string | undefined,
  tenantId: string,
  leadId: string,
): Promise<boolean> {
  if (!userId) return false;
  const [deal] = await db
    .select({ id: dealsTable.id })
    .from(dealsTable)
    .where(
      and(
        eq(dealsTable.leadId, leadId),
        eq(dealsTable.tenantId, tenantId),
        eq(dealsTable.assignedTo, userId),
      ),
    )
    .limit(1);
  return Boolean(deal);
}

export async function canAccessLead(
  req: Request,
  tenantId: string,
  leadId: string,
  permission = "leads:view_all",
): Promise<boolean> {
  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    return false;
  }

  // Política de 02/12/2026 (decisão do dono): dentro da empresa o acesso ao
  // lead é colaborativo — qualquer usuário ativo abre o lead, vê a inteligência
  // e anexa arquivos. A fronteira entre empresas continua valendo acima.
  if (req.user?.tenantId === tenantId) return true;

  if (await canViewAllScopedData(req, permission)) return true;

  const userId = req.user?.sub;
  if (!userId) return false;

  const [lead] = await db
    .select({ id: leadsTable.id })
    .from(leadsTable)
    .where(
      and(
        eq(leadsTable.id, leadId),
        eq(leadsTable.tenantId, tenantId),
        eq(leadsTable.assignedTo, userId),
      ),
    )
    .limit(1);

  if (lead) return true;

  // Quem é responsável pelo NEGÓCIO do lead também precisa ver o cliente.
  // Caso real (Krafht): o negócio está com a usuária, mas o cadastro do lead
  // está com outro usuário — a tela abria "Lead não encontrado" e o card do
  // kanban aparecia como "Cliente não informado".
  const [deal] = await db
    .select({ id: dealsTable.id })
    .from(dealsTable)
    .where(
      and(
        eq(dealsTable.leadId, leadId),
        eq(dealsTable.tenantId, tenantId),
        eq(dealsTable.assignedTo, userId),
      ),
    )
    .limit(1);

  return Boolean(deal);
}

export async function canAccessActivity(
  req: Request,
  tenantId: string,
  activityId: string,
): Promise<boolean> {
  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    return false;
  }
  if (await canViewAllScopedData(req, "activities:view_all")) return true;

  const userId = req.user?.sub;
  if (!userId) return false;

  const [activity] = await db
    .select({ id: activitiesTable.id })
    .from(activitiesTable)
    .where(
      and(
        eq(activitiesTable.id, activityId),
        eq(activitiesTable.tenantId, tenantId),
        or(
          eq(activitiesTable.responsavelId, userId),
          leadOwnedByUserCondition(userId, activitiesTable.leadId),
        )!,
      ),
    )
    .limit(1);

  return Boolean(activity);
}

export async function canAccessAgentTask(
  req: Request,
  tenantId: string,
  taskId: string,
): Promise<boolean> {
  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    return false;
  }
  if (await canViewAllScopedData(req, "tasks:view_all")) return true;

  const userId = req.user?.sub;
  if (!userId) return false;

  const [task] = await db
    .select({ id: agentTasksTable.id })
    .from(agentTasksTable)
    .where(
      and(
        eq(agentTasksTable.id, taskId),
        eq(agentTasksTable.tenantId, tenantId),
        leadOwnedByUserCondition(userId, agentTasksTable.leadId),
      ),
    )
    .limit(1);

  return Boolean(task);
}
