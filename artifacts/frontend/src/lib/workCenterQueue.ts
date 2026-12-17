export type WorkCenterQueueDeal = {
  id: string;
  leadId?: string | null;
  titulo: string;
  etapa: string;
  assignedTo?: string | null;
  updatedAt?: string | Date | null;
  relationshipStage?: string | null;
};

export type WorkCenterQueueLead = {
  id: string;
  nome: string;
  empresa?: string | null;
  assignedTo?: string | null;
  proximaAcao?: string | null;
  updatedAt?: string | Date | null;
};

export type WorkCenterQueueActivity = {
  status: string;
  leadId?: string | null;
  dealId?: string | null;
  titulo: string;
  dataVencimento?: string | Date | null;
  responsavelId?: string | null;
};

export type WorkCenterNextActivity = {
  titulo: string;
  dataVencimento?: string | null;
  responsavelId?: string | null;
};

export type WorkCenterQueueItem = {
  key: string;
  leadId?: string;
  dataIssue?: boolean;
  dealId?: string;
  leadName: string;
  company?: string | null;
  dealTitle: string;
  stage: string;
  ownerId?: string | null;
  nextActivity?: WorkCenterNextActivity;
  updatedAt?: string | Date | null;
};

const PENDING_ACTIVITY_STATUSES = new Set(["pendente", "planejado"]);
// Sentinela de histórico gravado quando o atendimento de aquecimento é
// retomado: o processo antigo permanece no banco para auditoria, mas não é
// mais um item ativo da fila (mesma regra usada no LeadWorkspace e no
// Pipeline de Relacionamento).
const HISTORY_RELATIONSHIP_STAGES = new Set(["aquecimento_retomado"]);

function toDeadline(value: string | Date | null | undefined) {
  if (value == null) return value;
  return value instanceof Date ? value.toISOString() : value;
}

function sortPending(list: WorkCenterQueueActivity[]) {
  return list.sort(
    (a, b) =>
      new Date(a.dataVencimento ?? "9999-12-31").getTime() -
      new Date(b.dataVencimento ?? "9999-12-31").getTime(),
  );
}

/**
 * Indexa as atividades pendentes em duas visões distintas:
 * - `byDeal`: atividades explicitamente ligadas ao negócio;
 * - `byLead`: apenas atividades sem negócio (lead-level).
 *
 * Uma atividade de outro negócio do mesmo lead NUNCA entra em `byLead`.
 * Antes ela contaminava todos os cards daquele lead (inclusive negócios novos),
 * fazendo a fila exibir prazo/ação de outro processo.
 */
export function indexPendingWorkCenterActivities(activities: WorkCenterQueueActivity[]) {
  const byDeal = new Map<string, WorkCenterQueueActivity[]>();
  const byLead = new Map<string, WorkCenterQueueActivity[]>();

  for (const activity of activities) {
    if (!PENDING_ACTIVITY_STATUSES.has(activity.status)) continue;

    if (activity.dealId) {
      const dealList = byDeal.get(activity.dealId) ?? [];
      dealList.push(activity);
      byDeal.set(activity.dealId, dealList);
    } else if (activity.leadId) {
      const leadList = byLead.get(activity.leadId) ?? [];
      leadList.push(activity);
      byLead.set(activity.leadId, leadList);
    }
  }

  for (const list of byDeal.values()) sortPending(list);
  for (const list of byLead.values()) sortPending(list);

  return { pendingByDeal: byDeal, pendingByLead: byLead };
}

export function isHistoricalRelationshipDeal(deal: Pick<WorkCenterQueueDeal, "relationshipStage">) {
  return Boolean(deal.relationshipStage && HISTORY_RELATIONSHIP_STAGES.has(deal.relationshipStage));
}

function leadFallbackNextActivity(
  lead: WorkCenterQueueLead | undefined,
  dealTitle?: string | null,
): WorkCenterNextActivity | undefined {
  const title = lead?.proximaAcao?.trim();
  if (!title) return undefined;

  const isProspectorAuto = Boolean(dealTitle?.toLocaleLowerCase("pt-BR").includes("prospector auto"));
  const actionDefinedAt = lead?.updatedAt ? new Date(lead.updatedAt).getTime() : Number.NaN;
  const dataVencimento =
    isProspectorAuto && Number.isFinite(actionDefinedAt)
      ? new Date(actionDefinedAt + 2 * 60 * 60 * 1000).toISOString()
      : null;

  return { titulo: title, dataVencimento };
}

function toNextActivity(activity: WorkCenterQueueActivity | undefined): WorkCenterNextActivity | undefined {
  if (!activity) return undefined;
  return {
    titulo: activity.titulo,
    dataVencimento: toDeadline(activity.dataVencimento),
    responsavelId: activity.responsavelId,
  };
}

export function buildWorkCenterQueue({
  deals,
  leads,
  activities,
  now = Date.now(),
}: {
  deals: WorkCenterQueueDeal[];
  leads: WorkCenterQueueLead[];
  activities: WorkCenterQueueActivity[];
  now?: number;
}): WorkCenterQueueItem[] {
  const leadById = new Map(leads.map((lead) => [lead.id, lead]));
  const { pendingByDeal, pendingByLead } = indexPendingWorkCenterActivities(activities);
  const items: WorkCenterQueueItem[] = [];
  const leadsWithDeal = new Set<string>();

  for (const deal of deals) {
    const lead = deal.leadId ? leadById.get(deal.leadId) : undefined;
    // O lead continua sendo "com negócio" mesmo quando o único card está em
    // histórico; assim ele não reaparece como "Atendimento ainda não iniciado".
    if (deal.leadId && lead) leadsWithDeal.add(deal.leadId);
    if (isHistoricalRelationshipDeal(deal)) continue;

    items.push({
      key: deal.id,
      leadId: lead?.id,
      dealId: deal.id,
      leadName: lead?.nome ?? deal.titulo ?? "Negócio sem identificação",
      company: lead?.empresa,
      dealTitle: deal.titulo,
      stage: deal.etapa,
      ownerId: deal.assignedTo ?? lead?.assignedTo,
      nextActivity:
        toNextActivity(pendingByDeal.get(deal.id)?.[0]) ??
        toNextActivity(lead?.id ? pendingByLead.get(lead.id)?.[0] : undefined) ??
        leadFallbackNextActivity(lead, deal.titulo),
      updatedAt: deal.updatedAt,
      dataIssue: !lead,
    });
  }

  for (const lead of leads) {
    if (leadsWithDeal.has(lead.id)) continue;
    items.push({
      key: "lead-" + lead.id,
      leadId: lead.id,
      leadName: lead.nome,
      company: lead.empresa,
      dealTitle: "Atendimento ainda não iniciado",
      stage: "sem_negocio",
      ownerId: lead.assignedTo,
      nextActivity:
        toNextActivity(pendingByLead.get(lead.id)?.[0]) ??
        leadFallbackNextActivity(lead, null),
    });
  }

  return items.sort((a, b) => {
    const aDue = a.nextActivity?.dataVencimento ? new Date(a.nextActivity.dataVencimento).getTime() : null;
    const bDue = b.nextActivity?.dataVencimento ? new Date(b.nextActivity.dataVencimento).getTime() : null;
    const aPriority = aDue != null && aDue < now ? 0 : !a.nextActivity || aDue == null ? 1 : 2;
    const bPriority = bDue != null && bDue < now ? 0 : !b.nextActivity || bDue == null ? 1 : 2;
    if (aPriority !== bPriority) return aPriority - bPriority;
    if (aDue != null && bDue != null && aDue !== bDue) return aDue - bDue;
    return new Date(b.updatedAt ?? 0).getTime() - new Date(a.updatedAt ?? 0).getTime();
  });
}
