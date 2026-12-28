import { and, eq, gte, lte } from "drizzle-orm";
import { abOcupacaoDiariaTable } from "@workspace/db";
import { withTenantTx } from "../ab/escopo.js";

/** Aggregate UH only: never infer category occupancy or booking history. */
export async function readRevenueOccupancy(tenantId:string, from:string, to:string) {
 return withTenantTx(tenantId, async tx => {
  const rows=await tx.select().from(abOcupacaoDiariaTable).where(and(
   eq(abOcupacaoDiariaTable.tenantId,tenantId),
   gte(abOcupacaoDiariaTable.data,from),lte(abOcupacaoDiariaTable.data,to)));
  return rows.map(row=>({date:row.data,booked:row.uh ?? null,adults:row.adultos ?? null,children:row.criancas ?? null,categoryId:null,source:"ab_daily_occupancy" as const}));
 });
}
