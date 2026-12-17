import { describe, expect, it } from "vitest";
import {
  buildWorkCenterQueue,
  indexPendingWorkCenterActivities,
  isHistoricalRelationshipDeal,
  type WorkCenterQueueActivity,
  type WorkCenterQueueDeal,
  type WorkCenterQueueLead,
} from "./workCenterQueue";

const NOW = new Date("2026-12-17T12:00:00.000Z").getTime();

const lead: WorkCenterQueueLead = {
  id: "lead-1",
  nome: "Ricardo",
  empresa: null,
  assignedTo: "owner-lead",
  proximaAcao: null,
  updatedAt: "2026-10-01T10:00:00.000Z",
};

const oldDeal: WorkCenterQueueDeal = {
  id: "deal-old",
  leadId: "lead-1",
  titulo: "Ricardo FRESHDENT",
  etapa: "negociacao",
  assignedTo: "owner-old",
  updatedAt: "2026-10-07T14:24:43.000Z",
  relationshipStage: null,
};

const newDeal: WorkCenterQueueDeal = {
  id: "deal-new",
  leadId: "lead-1",
  titulo: "Ricardo",
  etapa: "qualificado",
  assignedTo: "owner-new",
  updatedAt: "2026-12-17T13:21:47.000Z",
  relationshipStage: null,
};

describe("workCenterQueue", () => {
  it("não herda atividade de outro negócio do mesmo lead", () => {
    const activity: WorkCenterQueueActivity = {
      status: "pendente",
      leadId: "lead-1",
      dealId: "deal-old",
      titulo: "Vendi preparou acompanhamento para aprovação",
      dataVencimento: "2026-10-08T14:30:00.000Z",
    };

    const { pendingByLead } = indexPendingWorkCenterActivities([activity]);
    expect(pendingByLead.get("lead-1")).toBeUndefined();

    const queue = buildWorkCenterQueue({
      deals: [oldDeal, newDeal],
      leads: [lead],
      activities: [activity],
      now: NOW,
    });

    expect(queue.find((item) => item.dealId === "deal-old")?.nextActivity?.titulo)
      .toBe(activity.titulo);
    expect(queue.find((item) => item.dealId === "deal-new")?.nextActivity).toBeUndefined();
  });

  it("mantém atividade sem negócio como fallback do lead", () => {
    const leadActivity: WorkCenterQueueActivity = {
      status: "planejado",
      leadId: "lead-1",
      dealId: null,
      titulo: "Confirmar visita",
      dataVencimento: "2026-12-18T10:00:00.000Z",
    };

    const queue = buildWorkCenterQueue({
      deals: [newDeal],
      leads: [lead],
      activities: [leadActivity],
      now: NOW,
    });

    expect(queue[0]?.nextActivity).toMatchObject({
      titulo: "Confirmar visita",
      dataVencimento: "2026-12-18T10:00:00.000Z",
    });
  });

  it("usa a próxima ação do lead como último fallback, sem pegar a ação do negócio vizinho", () => {
    const queue = buildWorkCenterQueue({
      deals: [oldDeal, newDeal],
      leads: [{ ...lead, proximaAcao: "Retornar ligação" }],
      activities: [{
        status: "pendente",
        leadId: "lead-1",
        dealId: "deal-old",
        titulo: "Ação do negócio antigo",
        dataVencimento: "2026-10-08T14:30:00.000Z",
      }],
      now: NOW,
    });

    expect(queue.find((item) => item.dealId === "deal-new")?.nextActivity).toEqual({
      titulo: "Retornar ligação",
      dataVencimento: null,
    });
  });

  it("oculta negócio de aquecimento já retomado (histórico)", () => {
    const retomado: WorkCenterQueueDeal = {
      ...oldDeal,
      id: "deal-retomado",
      titulo: "Renato Rui Relogi — Retomada anterior",
      etapa: "em_aquecimento",
      relationshipStage: "aquecimento_retomado",
    };
    const ativo: WorkCenterQueueDeal = {
      ...newDeal,
      id: "deal-ativo",
      titulo: "Renato Rui Relogi — Retomada",
      etapa: "novo",
    };

    expect(isHistoricalRelationshipDeal(retomado)).toBe(true);
    expect(isHistoricalRelationshipDeal(ativo)).toBe(false);

    const queue = buildWorkCenterQueue({
      deals: [retomado, ativo],
      leads: [lead],
      activities: [],
      now: NOW,
    });

    expect(queue.map((item) => item.dealId)).toEqual(["deal-ativo"]);
  });

  it("não cria item 'sem negócio' para lead cujo único negócio está em histórico", () => {
    const queue = buildWorkCenterQueue({
      deals: [{ ...oldDeal, relationshipStage: "aquecimento_retomado" }],
      leads: [lead],
      activities: [],
      now: NOW,
    });

    expect(queue).toEqual([]);
  });

  it("preserva negócios ativos distintos do mesmo lead (não deduplica negócios legítimos)", () => {
    const queue = buildWorkCenterQueue({
      deals: [oldDeal, newDeal],
      leads: [lead],
      activities: [],
      now: NOW,
    });

    expect(queue).toHaveLength(2);
    expect(queue.map((item) => item.dealTitle).sort()).toEqual(["Ricardo", "Ricardo FRESHDENT"]);
  });
});
