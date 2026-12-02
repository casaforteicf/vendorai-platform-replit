import { COMMERCIAL_STAGE_ORDER, isSentinelStage } from "./pipeline-progress.js";

/**
 * Decisão única de movimentação de negócio (lote CRM-PIPELINE-CONFIABILIDADE).
 *
 * Recebe o estado atual e a intenção do cliente e devolve qual comando o
 * servidor deve executar: mover (mesma pipeline), retomar (Aquecimento → novo
 * processo comercial) ou transferir (troca de pipeline). Nada aqui toca banco:
 * é a matriz de transição testável em `deal-move-matrix.test.ts`.
 */
export const MOVABLE_PIPELINES = ["comercial", "aquecimento", "parceiros", "execucao", "suporte"] as const;
export type MovablePipeline = (typeof MOVABLE_PIPELINES)[number];

export type DealMoveIntent = {
  targetStage?: string;
  targetPipeline?: MovablePipeline;
  relationshipStage?: string;
};

export type DealMoveDecision =
  | { action: "move" }
  | { action: "resume" }
  | { action: "transfer"; targetPipeline: MovablePipeline; targetStage: string }
  | { action: "invalid"; code: string; message: string };

export function isCommercialDealStage(stage: string): boolean {
  return stage === "perdido" || (COMMERCIAL_STAGE_ORDER as readonly string[]).includes(stage);
}

export function decideDealMove(
  current: { pipeline: MovablePipeline; stage: string },
  intent: DealMoveIntent,
): DealMoveDecision {
  const leavingRelationship = current.pipeline === "aquecimento" || current.pipeline === "parceiros";

  if (intent.relationshipStage) {
    if (isSentinelStage(intent.relationshipStage)) {
      return {
        action: "invalid",
        code: intent.relationshipStage === "aquecimento_retomado" ? "USE_RESUME_COMMERCIAL_ENDPOINT" : "STAGE_IS_SENTINEL",
        message: intent.relationshipStage === "aquecimento_retomado"
          ? 'Use a ação "Retomar comercial" para encerrar o Aquecimento e abrir um novo processo no Comercial.'
          : "Esse estado é interno (histórico/transferência) e não pode ser usado como etapa.",
      };
    }
    // Etapa interna de Aquecimento/Parceiros (ex.: arrastar dentro da coluna).
    return { action: "move" };
  }

  if (intent.targetPipeline && intent.targetPipeline !== current.pipeline) {
    // Retomada é o caminho do Aquecimento para o Comercial (novo processo).
    // Parceiro que vira comercial passa pela transferência normal.
    if (intent.targetPipeline === "comercial" && current.pipeline === "aquecimento") {
      return { action: "resume" };
    }
    if (!intent.targetStage) {
      return {
        action: "invalid",
        code: "MOVE_TARGET_REQUIRED",
        message: "Transferência exige a etapa de destino na pipeline escolhida.",
      };
    }
    return { action: "transfer", targetPipeline: intent.targetPipeline, targetStage: intent.targetStage };
  }

  if (leavingRelationship && intent.targetStage && isCommercialDealStage(intent.targetStage)) {
    if (current.pipeline === "aquecimento") return { action: "resume" };
    return { action: "transfer", targetPipeline: "comercial", targetStage: intent.targetStage };
  }

  if (intent.targetStage) return { action: "move" };

  return {
    action: "invalid",
    code: "MOVE_TARGET_REQUIRED",
    message: "Informe targetStage, targetPipeline ou relationshipStage.",
  };
}
