import stagesCatalog from "./pipeline-stages.json";

/**
 * Fonte única das etapas (lote CRM-PIPELINE-CONFIABILIDADE).
 * Os arrays abaixo são derivados de `pipeline-stages.json`; a lista exposta na
 * UI e a semente por tenant também partem dele. Não recriar listas literais.
 */
export type PipelineStageDefinition = { key: string; label: string };

export function pipelineStages(pipeline: keyof typeof stagesCatalog.pipelines): PipelineStageDefinition[] {
  return (stagesCatalog.pipelines[pipeline].stages || []).map((stage) => ({ key: stage.key, label: stage.label }));
}

export function pipelineStageOrder(pipeline: keyof typeof stagesCatalog.pipelines): readonly string[] {
  return stagesCatalog.pipelines[pipeline].order;
}

export function pipelineStageLabel(pipeline: keyof typeof stagesCatalog.pipelines, key: string): string | null {
  return pipelineStages(pipeline).find((stage) => stage.key === key)?.label ?? null;
}

/** Estados internos (histórico/transferência) que NUNCA são etapas configuráveis. */
export const SENTINEL_STAGES: ReadonlySet<string> = new Set(stagesCatalog.sentinels);
export function isSentinelStage(stage: string | null | undefined): boolean {
  return Boolean(stage) && SENTINEL_STAGES.has(String(stage));
}

export const COMMERCIAL_STAGE_ORDER: readonly string[] = pipelineStageOrder("comercial");
export const EXECUTION_STAGE_ORDER: readonly string[] = pipelineStageOrder("execucao");
export const SUPPORT_STAGE_ORDER: readonly string[] = pipelineStageOrder("suporte");
export const PARTNER_STAGE_ORDER: readonly string[] = pipelineStageOrder("parceiros");
export const AQUECIMENTO_STAGE_ORDER: readonly string[] = pipelineStageOrder("aquecimento");
export const SCOUT_STAGE_ORDER: readonly string[] = pipelineStageOrder("scout");

export const SAAS_STAGE_ORDER = [
  "lead_qualificado",
  "demo_agendada",
  "trial_ativo",
  "proposta_enviada",
  "fechamento",
  "onboarding",
  "expansao",
] as const;

export const TERMINAL_WORK_STAGES: ReadonlySet<string> = new Set(stagesCatalog.terminal.trabalho);
export const TERMINAL_DEAL_STAGES: ReadonlySet<string> = new Set(stagesCatalog.terminal.comercial);
export const TERMINAL_RELATIONSHIP_STAGES: ReadonlySet<string> = new Set(stagesCatalog.terminal.relationship);

export function stageIndex(order: readonly string[], stage: string | null | undefined): number {
  if (!stage) return -1;
  return order.indexOf(stage);
}

export function isBackwardMove(order: readonly string[], current: string | null | undefined, target: string | null | undefined): boolean {
  const currentIndex = stageIndex(order, current);
  const targetIndex = stageIndex(order, target);
  if (currentIndex < 0 || targetIndex < 0) return false;
  return targetIndex < currentIndex;
}

export function canAdvanceWorkCard(pipeline: string, current: string, target: string): boolean {
  if (target === current) return true;
  if (target === "cancelado") return true;
  if (TERMINAL_WORK_STAGES.has(current)) return false;
  const order = pipeline === "suporte" ? SUPPORT_STAGE_ORDER : EXECUTION_STAGE_ORDER;
  return !isBackwardMove(order, current, target);
}
