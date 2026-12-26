import { and, eq, lte, gte, inArray, ne, sql } from "drizzle-orm";
import { abOrdensCompraTable as oc, abOrdemCompraItensTable as item } from "@workspace/db";
import type { withTenantTx } from "./escopo.js";
type Tx = Parameters<Parameters<typeof withTenantTx>[1]>[0];
export class CompraRepetida extends Error {}
export async function conferirCobertura(tx:Tx,tenantId:string,inicio:string,fim:string,ids:string[]){
  if(!ids.length)return;
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${"ab:oc:"+tenantId},0))`);
  const [existente]=await tx.select({id:oc.id,nome:item.insumoNome}).from(oc)
    .innerJoin(item,and(eq(oc.id,item.ordemId),eq(oc.tenantId,item.tenantId)))
    .where(and(eq(oc.tenantId,tenantId),lte(oc.coberturaInicio,fim),gte(oc.coberturaFim,inicio),
      ne(oc.status,"cancelada"),inArray(item.insumoId,ids))).limit(1);
  if(existente)throw new CompraRepetida(existente.nome+" já consta na OC-"+existente.id.slice(0,8).toUpperCase()+" em datas coincidentes. Confira o saldo da ordem e separe a demanda ainda não coberta.");
}
