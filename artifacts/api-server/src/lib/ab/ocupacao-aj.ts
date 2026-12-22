import { and, eq, inArray } from "drizzle-orm";
import { tenantsTable, abOcupacaoDiariaTable, abParametrosTable } from "@workspace/db";
import type { withTenantTx } from "./escopo.js";
import { calcularDemandaServico, composicaoPrevista, type ServicoAlimentacao } from "./demanda.js";
import { entradaDemandaDoServico } from "./quantitativo-cardapio.js";
import { consolidarConfiguracao, numeroParametro, percentualParaFracao } from "./parametros.js";

type Tx = Parameters<Parameters<typeof withTenantTx>[1]>[0];
export async function usaOcupacaoDoDia(tx: Tx, tenantId: string) {
  const [t] = await tx.select({ codigo: tenantsTable.tenantCode, slug: tenantsTable.slug, sub: tenantsTable.subdomainSlug })
    .from(tenantsTable).where(eq(tenantsTable.id, tenantId)).limit(1);
  return [t?.codigo,t?.slug,t?.sub].some(x => x?.toLowerCase().replace(/[^a-z0-9]/g,"") === "ajhotel");
}

export function doHotel(servico: string) {
  return ["cafe_manha","lanche_manha","almoco","lanche_tarde","jantar","refeitorio"].includes(servico);
}

// Recalcula na leitura sem apagar o registro original ou alterar o histórico fechado.
export async function alinharPrevisoes<T extends {data:string; servico:string}>(tx:Tx, tenantId:string, rows:T[], aj?:boolean) {
  if (!rows.length || !(aj ?? await usaOcupacaoDoDia(tx,tenantId))) return rows;
  const hoje = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
  const datas = [...new Set(rows.filter(r=>doHotel(r.servico) && r.data>=hoje).map(r=>r.data))];
  if (!datas.length) return rows;
  const dias = await tx.select().from(abOcupacaoDiariaTable).where(and(eq(abOcupacaoDiariaTable.tenantId,tenantId),inArray(abOcupacaoDiariaTable.data,datas)));
  const mapa = new Map(dias.map(d=>[d.data,d]));
  const config = consolidarConfiguracao(await tx.select().from(abParametrosTable).where(eq(abParametrosTable.tenantId,tenantId)));
  return rows.map(row=>{
    const s=row.servico as ServicoAlimentacao;
    const base=entradaDemandaDoServico(mapa.get(row.data),s);
    if (!base || !doHotel(s)) return row;
    const fator=(key:string)=>percentualParaFracao(numeroParametro(config,key,s));
    const demanda=calcularDemandaServico(base,{servico:s,adesao:1,margemSeguranca:0,
      equivalenciaInfantil:fator("demanda.equivalencia_infantil"),
      equivalenciaInfantil06:fator("demanda.equivalencia_infantil_0_6"),
      equivalenciaInfantil712:fator("demanda.equivalencia_infantil_7_12")});
    const ocupacao=base.adultos+base.criancas+base.visitantes+base.funcionarios;
    const {equivalentes,adultosPrevistos,criancas06Previstas,criancas712Previstas}=composicaoPrevista(base,demanda,ocupacao);
    return {...row,ocupacao,adultosEquivalentes:equivalentes,adultosPrevistos,criancas06Previstas,criancas712Previstas,origemOcupacao:true};
  });
}
