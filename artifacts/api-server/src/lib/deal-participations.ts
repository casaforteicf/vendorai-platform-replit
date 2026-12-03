import { and, eq } from "drizzle-orm";
import { db, dealTenantParticipationsTable } from "@workspace/db";

/**
 * Encerra as participações ativas de um negócio que chegou a uma etapa terminal
 * (lote REDE-DE-PARCEIROS — Fase 3). O histórico permanece: a linha só passa a
 * status "ended" com data, e deixa de aparecer em "Negócios de parceiros".
 */
export async function endDealParticipations(dealId: string): Promise<number> {
  const ended = await db.update(dealTenantParticipationsTable)
    .set({ status: "ended", endedAt: new Date(), updatedAt: new Date() })
    .where(and(
      eq(dealTenantParticipationsTable.dealId, dealId),
      eq(dealTenantParticipationsTable.status, "active"),
    ))
    .returning({ id: dealTenantParticipationsTable.id });
  return ended.length;
}
