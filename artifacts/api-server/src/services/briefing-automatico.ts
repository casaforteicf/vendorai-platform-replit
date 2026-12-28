import { usaOcupacaoDoDia, doHotel } from "../lib/ab/ocupacao-aj.js";
/**
 * Briefing automático a partir da ocupação.
 *
 * Padrão operacional do hotel:
 *  - café da manhã = hóspedes presentes;
 *  - almoço = hóspedes + day use + passantes;
 *  - jantar = hóspedes + jantar extra + passantes.
 *
 * A adesão configurada em Parâmetros é respeitada. Quando ela não existe, este
 * fluxo usa 100% (padrão operacional) e registra a origem na observação —
 * nunca altera o parâmetro oficial nem sobrescreve briefing existente sem
 * `sobrescrever`.
 */
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import {
  abBriffingPrevisoesTable,
  abOcupacaoDiariaTable,
  abParametrosTable,
} from "@workspace/db";
import { withTenantTx } from "../lib/ab/escopo.js";
import { calcularDemandaServico, composicaoPrevista } from "../lib/ab/demanda.js";
import {
  consolidarConfiguracao,
  numeroParametro,
  percentualParaFracao,
} from "../lib/ab/parametros.js";
import { entradaDemandaDoServico } from "../lib/ab/quantitativo-cardapio.js";
import { dataBaseOcupacao, diaAnterior, servicoUsaDiaAnterior } from "../lib/ab/ocupacao-servico.js";

const SERVICOS = ["cafe_manha", "almoco", "jantar", "refeitorio", "refeitorio_noite", "lanche_manha", "lanche_tarde", "evento"] as const;

export type ResultadoBriefingAutomatico = {
  datas: string[];
  criados: number;
  preservados: number;
  semDados: string[];
  porServico: Record<string, number>;
};

export async function gerarBriefingsPadrao(
  tenantId: string,
  datas: string[],
  opcoes: { sobrescrever?: boolean } = {},
): Promise<ResultadoBriefingAutomatico> {
  const originais = new Set(datas.filter((data) => /^\d{4}-\d{2}-\d{2}$/.test(data)));
  const seguinte = (data: string) => { const dia = new Date(`${data}T12:00:00Z`); dia.setUTCDate(dia.getUTCDate() + 1); return dia.toISOString().slice(0, 10); };
  const unicas = [...new Set([...originais, ...[...originais].map(seguinte)])].sort();
  if (unicas.length === 0) return { datas: [], criados: 0, preservados: 0, semDados: [], porServico: {} };

  return withTenantTx(tenantId, async (tx) => {
    const aj = await usaOcupacaoDoDia(tx, tenantId);
    const parametros = await tx
      .select({ chave: abParametrosTable.chave, servico: abParametrosTable.servico, valor: abParametrosTable.valor })
      .from(abParametrosTable)
      .where(eq(abParametrosTable.tenantId, tenantId));
    const config = consolidarConfiguracao(parametros);
    const ocupacoes = await tx.select().from(abOcupacaoDiariaTable).where(and(
      eq(abOcupacaoDiariaTable.tenantId, tenantId),
      gte(abOcupacaoDiariaTable.data, diaAnterior(unicas[0]!)),
      lte(abOcupacaoDiariaTable.data, unicas[unicas.length - 1]!),
    ));
    const existentes = await tx.select().from(abBriffingPrevisoesTable).where(and(
      eq(abBriffingPrevisoesTable.tenantId, tenantId),
      inArray(abBriffingPrevisoesTable.data, unicas),
    ));
    const porData = new Map(ocupacoes.map((item) => [item.data, item]));
    const existentePorChave = new Map(existentes.map((item) => [`${item.data}|${item.servico}`, item]));

    let criados = 0;
    let preservados = 0;
    const semDados: string[] = [];
    const porServico: Record<string, number> = {};

    for (const data of unicas) {
      let temAlgumDado = false;

      for (const servico of SERVICOS) {
        if (!originais.has(data) && (aj || !servicoUsaDiaAnterior(servico))) continue;
        // A diária vale a partir das 15h: café, lanche da manhã e almoço são
        // dimensionados por quem dormiu na véspera; o resto usa o próprio dia.
        const ocupacao = porData.get(aj ? data : dataBaseOcupacao(data, servico));
        const base = entradaDemandaDoServico(ocupacao, servico, config, data);
        if (!base) continue;
        temAlgumDado = true;
        const chave = `${data}|${servico}`;
        if (existentePorChave.has(chave) && !opcoes.sobrescrever) {
          preservados += 1;
          continue;
        }
        const adesaoConfigurada = percentualParaFracao(numeroParametro(config, "demanda.adesao", servico));
        const adesao = aj && doHotel(servico) ? 1 : adesaoConfigurada ?? 1;
        const demanda = calcularDemandaServico(base, {
          servico,
          adesao,
          equivalenciaInfantil: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil", servico)),
          equivalenciaInfantil06: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil_0_6", servico)),
          equivalenciaInfantil712: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil_7_12", servico)),
          margemSeguranca: aj && doHotel(servico) ? 0 : percentualParaFracao(numeroParametro(config, "demanda.margem_seguranca", servico)),
        });
        if (demanda.pessoasPrevistas === null) continue;
        // Arredonda pessoas para cima: a margem pode gerar 50,4 pessoas e o
        // banco exige adultos_equivalentes <= ocupacao. O equivalente é
        // limitado às pessoas para não violar a constraint por arredondamento.
        const pessoas = Math.ceil(demanda.pessoasPrevistas);
        const { adultosPrevistos, criancas06Previstas, criancas712Previstas, equivalentes } = composicaoPrevista(base, demanda, pessoas);
        await tx.insert(abBriffingPrevisoesTable).values({
          tenantId,
          data,
          servico,
          ocupacao: pessoas,
          adultosEquivalentes: equivalentes,
          adultosPrevistos,
          criancas06Previstas,
          criancas712Previstas,
          createdBy: "sistema:briefing-automatico",
          observacoes: aj && doHotel(servico) ? "Ocupação do próprio dia" : adesaoConfigurada === null
            ? "Gerado da ocupação; adesão padrão 100% (não configurada). Ajuste em Parâmetros."
            : "Gerado da ocupação com adesão configurada.",
        }).onConflictDoUpdate({
          target: [abBriffingPrevisoesTable.tenantId, abBriffingPrevisoesTable.data, abBriffingPrevisoesTable.servico],
          set: { ocupacao: pessoas, adultosEquivalentes: equivalentes, adultosPrevistos, criancas06Previstas, criancas712Previstas, updatedAt: new Date() },
        });
        criados += 1;
        porServico[servico] = (porServico[servico] ?? 0) + 1;
      }
      if (!temAlgumDado) semDados.push(data);
    }

    return { datas: unicas, criados, preservados, semDados, porServico };
  });
}
