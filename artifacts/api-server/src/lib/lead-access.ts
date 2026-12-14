/**
 * Regra única de acesso de escrita a um lead.
 *
 * Existe porque a mesma decisão estava duplicada em várias rotas e a mensagem
 * era sempre "Access denied to this lead" — em inglês, sem motivo e sem dizer
 * o que fazer. Pior: no upload de anexos o arquivo era enviado ao storage
 * ANTES desta checagem, então a falha deixava um objeto órfão.
 *
 * Aqui ficam, em um só lugar:
 *  - a busca do vínculo de empresa representante (mesma regra usada pelas
 *    leituras/mutações por ID em `routes/leads.ts`);
 *  - a decisão de escrita, com código e mensagem acionável em português.
 *
 * Regras (idênticas às de `leads.ts`):
 *  1. super_admin escreve em qualquer lead.
 *  2. Mesmo tenant: quem enxerga a carteira inteira (super_admin, tenant_admin
 *     ou userFunction "administrador") escreve; os demais só no próprio lead.
 *  3. Outro tenant: só via vínculo de empresa representante com permissão
 *     "leads" e o lead vinculado àquela função.
 */
import { and, eq } from "drizzle-orm";
import { db, leadsTable, tenantUserFunctionsTable } from "@workspace/db";
import { seesWholeTenantWallet, type CrmWalletViewer } from "./crm-visibility.js";

type Viewer = CrmWalletViewer & { sub?: string | null; tenantId?: string | null };

export interface LeadForWrite {
  id: string;
  tenantId: string;
  assignedTo: string | null;
  representativeFunctionId: string | null;
}

export type LeadWriteDenial = {
  ok: false;
  status: 403 | 404;
  code: "LEAD_NOT_FOUND" | "LEAD_OTHER_TENANT" | "LEAD_OUTSIDE_WALLET";
  message: string;
};

export type LeadWriteDecision = { ok: true; lead: LeadForWrite } | LeadWriteDenial;

const DENY_OTHER_TENANT: LeadWriteDenial = {
  ok: false,
  status: 403,
  code: "LEAD_OTHER_TENANT",
  message: "Este lead pertence a outra empresa. Troque para a empresa responsável para trabalhar nele.",
};

const DENY_OUTSIDE_WALLET: LeadWriteDenial = {
  ok: false,
  status: 403,
  code: "LEAD_OUTSIDE_WALLET",
  message: "Este lead está com outro responsável. Peça a transferência para o seu nome ou fale com um administrador para editar anexos e dados.",
};

export const LEAD_NOT_FOUND: LeadWriteDenial = {
  ok: false,
  status: 404,
  code: "LEAD_NOT_FOUND",
  message: "Lead não encontrado.",
};

/**
 * Vínculo de empresa representante ligando o tenant do usuário ao tenant do
 * lead. Mantido aqui (e não no arquivo de rotas) para que a pré-checagem de
 * upload use exatamente a mesma regra da mutação.
 */
export async function findRepresentativeLeadAccess(
  req: { user?: Viewer | null },
  targetTenantId: string,
  functionId?: string | null,
) {
  const sourceTenantId = req.user?.tenantId;
  if (!sourceTenantId || sourceTenantId === targetTenantId) return null;

  const conditions = [
    eq(tenantUserFunctionsTable.tenantId, targetTenantId),
    eq(tenantUserFunctionsTable.linkedTenantId, sourceTenantId),
    eq(tenantUserFunctionsTable.kind, "external_company"),
  ];
  if (functionId) conditions.push(eq(tenantUserFunctionsTable.id, functionId));

  const [link] = await db
    .select()
    .from(tenantUserFunctionsTable)
    .where(and(...conditions))
    .limit(1);

  if (!link || link.leadAssignmentEnabled === false || !Array.isArray(link.permissions) || !link.permissions.includes("leads")) return null;

  const allowedUsers = Array.isArray(link.representativeUserIds) ? link.representativeUserIds : [];
  if (allowedUsers.length > 0 && req.user?.sub && !allowedUsers.includes(req.user.sub)) return null;
  return link;
}

/**
 * Escopo da escrita:
 * - `lead`: edição do lead (dados comerciais, etapa, responsável). Continua
 *   restrita à carteira para quem não administra.
 * - `attachments`: anexos do lead. Dentro do tenant é **colaborativo** — qualquer
 *   usuário ativo pode anexar em qualquer lead (decisão do dono, 02/12/2026).
 *   A fronteira entre empresas continua valendo.
 */
export type LeadWriteScope = "lead" | "attachments";

/** Decide, sem efeito colateral, se o usuário pode escrever neste lead. */
export async function decideLeadWriteAccess(
  req: { user?: Viewer | null },
  lead: LeadForWrite,
  options: { scope?: LeadWriteScope } = {},
): Promise<LeadWriteDecision> {
  const scope = options.scope ?? "lead";
  const viewer = req.user ?? null;

  if (viewer?.platformRole === "super_admin") return { ok: true, lead };

  const isOwnTenant = lead.tenantId === viewer?.tenantId;
  const representative = isOwnTenant
    ? null
    : await findRepresentativeLeadAccess(req, lead.tenantId, lead.representativeFunctionId);

  if (!isOwnTenant && (!representative || lead.representativeFunctionId !== representative.id)) {
    return DENY_OTHER_TENANT;
  }

  // Anexo: colaboração liberada dentro do tenant.
  if (scope === "attachments") return { ok: true, lead };

  if (!representative && !seesWholeTenantWallet(viewer) && lead.assignedTo !== viewer?.sub) {
    return DENY_OUTSIDE_WALLET;
  }

  return { ok: true, lead };
}

/** Carrega o mínimo do lead e aplica a regra de escrita. */
export async function resolveLeadWriteAccess(
  req: { user?: Viewer | null },
  leadId: string,
  options: { scope?: LeadWriteScope } = {},
): Promise<LeadWriteDecision> {
  const [lead] = await db
    .select({
      id: leadsTable.id,
      tenantId: leadsTable.tenantId,
      assignedTo: leadsTable.assignedTo,
      representativeFunctionId: leadsTable.representativeFunctionId,
    })
    .from(leadsTable)
    .where(eq(leadsTable.id, leadId))
    .limit(1);

  if (!lead) return LEAD_NOT_FOUND;
  return decideLeadWriteAccess(req, lead, options);
}

/**
 * Leitura do detalhe do lead: colaborativa dentro do tenant (qualquer usuário
 * ativo abre o lead), restrita entre empresas — só via empresa representante.
 * Listagens continuam usando a carteira (`buildUserFunctionFilter`).
 */
export async function decideLeadReadAccess(
  req: { user?: Viewer | null },
  lead: LeadForWrite,
): Promise<LeadWriteDecision> {
  const viewer = req.user ?? null;

  if (viewer?.platformRole === "super_admin") return { ok: true, lead };

  const isOwnTenant = lead.tenantId === viewer?.tenantId;
  if (isOwnTenant) return { ok: true, lead };

  const representative = await findRepresentativeLeadAccess(req, lead.tenantId, lead.representativeFunctionId);
  if (!representative || lead.representativeFunctionId !== representative.id) {
    return DENY_OTHER_TENANT;
  }

  return { ok: true, lead };
}
