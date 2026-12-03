import { and, eq, ne } from "drizzle-orm";
import { db, leadStageDynamicQuestionsTable } from "@workspace/db";
import type { Logger } from "pino";

/**
 * Reconcilia perguntas dinâmicas ao mudar a etapa do negócio.
 *
 * Perguntas pendentes de outras etapas ficam obsoletas e não devem continuar
 * aparecendo como se ainda fossem da etapa atual. A linha NÃO é apagada: muda
 * para `descartada`, preservando texto, origem e histórico. Idempotente: só
 * toca registros ainda `pendente` do mesmo tenant/lead/deal.
 */
export async function discardStalePendingStageQuestions(input: {
  tenantId: string;
  leadId: string;
  dealId?: string | null;
  currentStageKey: string;
  log?: Logger;
}): Promise<number> {
  if (!input.dealId || !input.currentStageKey) return 0;

  const discarded = await db
    .update(leadStageDynamicQuestionsTable)
    .set({ status: "descartada", updatedAt: new Date() })
    .where(and(
      eq(leadStageDynamicQuestionsTable.tenantId, input.tenantId),
      eq(leadStageDynamicQuestionsTable.leadId, input.leadId),
      eq(leadStageDynamicQuestionsTable.dealId, input.dealId),
      eq(leadStageDynamicQuestionsTable.status, "pendente"),
      ne(leadStageDynamicQuestionsTable.stageKey, input.currentStageKey),
    ))
    .returning({ id: leadStageDynamicQuestionsTable.id });

  if (discarded.length > 0) {
    input.log?.info(
      { tenantId: input.tenantId, leadId: input.leadId, dealId: input.dealId, count: discarded.length },
      "stage-questions: perguntas de etapas anteriores descartadas",
    );
  }

  return discarded.length;
}
