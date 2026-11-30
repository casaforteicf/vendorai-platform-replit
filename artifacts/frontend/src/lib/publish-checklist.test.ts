import { describe, expect, it } from "vitest";
import { buildPublishChecklist } from "./publish-checklist";

describe("checklist de publicação do anúncio", () => {
  it("começa no criativo quando nada foi feito", () => {
    const checklist = buildPublishChecklist({ creativeApproved: false, published: false, active: false, dailyBudget: "50.00" });
    expect(checklist.steps.map((step) => step.state)).toEqual(["current", "pending", "pending"]);
    expect(checklist.next?.key).toBe("criativo");
    expect(checklist.done).toBe(false);
    // deixa explícito que publicar não gasta
    expect(checklist.steps[1]!.detail).toContain("sem iniciar gasto");
  });

  it("avança para publicar depois de aprovar o criativo", () => {
    const checklist = buildPublishChecklist({ creativeApproved: true, published: false, active: false, dailyBudget: "50.00" });
    expect(checklist.steps.map((step) => step.state)).toEqual(["done", "current", "pending"]);
    expect(checklist.next?.label).toBe("Publicar pausado");
  });

  it("aponta a ativação como próximo passo, com o limite de gasto", () => {
    const checklist = buildPublishChecklist({ creativeApproved: true, published: true, active: false, dailyBudget: "120.5" });
    expect(checklist.steps.map((step) => step.state)).toEqual(["done", "done", "current"]);
    expect(checklist.next?.key).toBe("ativa");
    expect(checklist.steps[2]!.detail).toContain("R$ 120.50/dia");
  });

  it("marca concluído quando está ativa", () => {
    const checklist = buildPublishChecklist({ creativeApproved: true, published: true, active: true });
    expect(checklist.done).toBe(true);
    expect(checklist.next).toBeNull();
    expect(checklist.steps[2]!.detail).toContain("o limite diário definido");
  });
});
