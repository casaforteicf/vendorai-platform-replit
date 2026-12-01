export type PublishStepKey = "criativo" | "pausada" | "ativa";
export type PublishStepState = "done" | "current" | "pending";

export interface PublishChecklistStep {
  key: PublishStepKey;
  label: string;
  detail: string;
  state: PublishStepState;
}

export interface PublishChecklist {
  steps: PublishChecklistStep[];
  next: { key: PublishStepKey; label: string } | null;
  done: boolean;
}

/**
 * Checklist de publicação do anúncio.
 *
 * Publicar e ativar são ações separadas por decisão de produto: publicar envia
 * em modo pausado e **não** gasta; só ativar inicia a veiculação. Sem esse
 * desenho explícito o usuário não sabe onde está no fluxo nem quando o gasto
 * começa. Três passos, sempre na mesma ordem:
 *   1. criativo aprovado
 *   2. campanha publicada pausada
 *   3. campanha ativada (gasto)
 */
export function buildPublishChecklist(input: {
  creativeApproved: boolean;
  published: boolean;
  active: boolean;
  dailyBudget?: string | number | null;
}): PublishChecklist {
  const budget = Number(input.dailyBudget ?? 0);
  const budgetLabel = Number.isFinite(budget) && budget > 0 ? `R$ ${budget.toFixed(2)}/dia` : "o limite diário definido";

  const steps: PublishChecklistStep[] = [
    {
      key: "criativo",
      label: "Criativo aprovado",
      detail: input.creativeApproved ? "Aprovado e pronto para enviar." : "Revise títulos, descrições e imagem e aprove.",
      state: input.creativeApproved ? "done" : "current",
    },
    {
      key: "pausada",
      label: "Publicar pausado",
      detail: input.published
        ? "Enviado para a plataforma em modo pausado."
        : "Envia para a plataforma sem iniciar gasto.",
      state: input.published ? "done" : input.creativeApproved ? "current" : "pending",
    },
    {
      key: "ativa",
      label: "Ativar veiculação",
      detail: input.active ? `Ativa, com gasto de até ${budgetLabel}.` : `Só ao ativar o gasto começa (até ${budgetLabel}).`,
      state: input.active ? "done" : input.published ? "current" : "pending",
    },
  ];

  const nextStep = steps.find((step) => step.state !== "done") ?? null;
  return {
    steps,
    next: nextStep ? { key: nextStep.key, label: nextStep.label } : null,
    done: steps.every((step) => step.state === "done"),
  };
}
