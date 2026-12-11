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
import { calcularDemandaServico } from "../lib/ab/demanda.js";
import {
  consolidarConfiguracao,
  numeroParametro,
  percentualParaFracao,
} from "../lib/ab/parametros.js";
import { dataBaseOcupacao, diaAnterior } from "../lib/ab/ocupacao-servico.js";

const SERVICOS = ["cafe_manha", "almoco", "jantar", "refeitorio", "lanche_manha", "lanche_tarde"] as const;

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
  const unicas = [...new Set(datas.filter((data) => /^\d{4}-\d{2}-\d{2}$/.test(data)))].sort();
  if (unicas.length === 0) return { datas: [], criados: 0, preservados: 0, semDados: [], porServico: {} };

  return withTenantTx(tenantId, async (tx) => {
    const parametros = await tx
      .select({ chave: abParametrosTable.chave, servico: abParametrosTable.servico, valor: abParametrosTable.valor })
      .from(abParametrosTable)
      .where(eq(abParametrosTable.tenantId, tenantId));
    const config = consolidarConfiguracao(parametros);
    const ocupacoes = await tx.select().from(abOcupacaoDiariaTable).where(and(
      eq(abOcupacaoDiariaTable.tenantId, tenantId),
      gte(abOcupacaoDiariaTable.data, unicas[0]!),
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
        // A diária vale a partir das 15h: café, lanche da manhã e almoço são
        // dimensionados por quem dormiu na véspera; o resto usa o próprio dia.
        const ocupacao = porData.get(dataBaseOcupacao(data, servico));
        const adultos = ocupacao?.adultos ?? ocupacao?.previsaoAdultos ?? null;
        const criancas = ocupacao?.criancas ?? ocupacao?.previsaoCriancas ?? null;
        const criancas06 = ocupacao?.criancas06 ?? null;
        const criancas712 = ocupacao?.criancas712 ?? null;
        const temFaixasEtarias = criancas06 !== null && criancas712 !== null;
        const funcionarios = ocupacao?.funcionarios ?? null;
        if (adultos !== null || criancas !== null || funcionarios !== null) temAlgumDado = true;
        const dayUse = ocupacao?.dayUse ?? 0;
        const passantes = ocupacao?.passantes ?? 0;
        const jantarExtra = ocupacao?.jantarExtra ?? 0;

        const chave = `${data}|${servico}`;
        if (existentePorChave.has(chave) && !opcoes.sobrescrever) {
          preservados += 1;
          continue;
        }
        if (servico === "refeitorio") {
          if (funcionarios === null) continue;
        } else if (adultos === null && criancas === null) {
          continue;
        }
        const adesaoConfigurada = percentualParaFracao(numeroParametro(config, "demanda.adesao", servico));
        const adesao = adesaoConfigurada ?? 1; // padrão operacional: 100%
        const visitantes = servico === "almoco" ? dayUse + passantes : servico === "jantar" ? jantarExtra + passantes : 0;
        const demanda = calcularDemandaServico({
          adultos: servico === "refeitorio" ? 0 : adultos ?? 0,
          criancas: servico === "refeitorio" ? 0 : criancas ?? 0,
          criancas06: servico === "refeitorio" || !temFaixasEtarias ? null : criancas06,
          criancas712: servico === "refeitorio" || !temFaixasEtarias ? null : criancas712,
          visitantes: servico === "refeitorio" ? 0 : visitantes,
          eventos: 0,
          funcionarios: servico === "refeitorio" ? funcionarios ?? 0 : 0,
        }, {
          servico,
          adesao,
          equivalenciaInfantil: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil", servico)),
          equivalenciaInfantil06: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil_0_6", servico)),
          equivalenciaInfantil712: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil_7_12", servico)),
          margemSeguranca: percentualParaFracao(numeroParametro(config, "demanda.margem_seguranca", servico)),
        });
        if (demanda.pessoasPrevistas === null) continue;
        // Arredonda pessoas para cima: a margem pode gerar 50,4 pessoas e o
        // banco exige adultos_equivalentes <= ocupacao. O equivalente é
        // limitado às pessoas para não violar a constraint por arredondamento.
        const pessoas = Math.ceil(demanda.pessoasPrevistas);
        let adultosPrevistos: number | null = null;
        let criancas06Previstas: number | null = null;
        let criancas712Previstas: number | null = null;
        if (temFaixasEtarias && servico !== "refeitorio") {
          const adultosBase = (adultos ?? 0) + visitantes;
          const pesos = [adultosBase, criancas06 ?? 0, criancas712 ?? 0];
          const pesoTotal = pesos.reduce((soma, valor) => soma + valor, 0);
          const quotas = pesoTotal > 0 ? pesos.map(valor => pessoas * valor / pesoTotal) : [pessoas, 0, 0];
          const distribuidos = quotas.map(Math.floor);
          let restante = pessoas - distribuidos.reduce((soma, valor) => soma + valor, 0);
          const ordem = quotas.map((quota, indice) => ({ indice, fracao: quota - Math.floor(quota) })).sort((a, b) => b.fracao - a.fracao);
          for (let indice = 0; indice < restante; indice += 1) {
            const alvo = ordem[indice % ordem.length]!.indice;
            distribuidos[alvo] = distribuidos[alvo]! + 1;
          }
          [adultosPrevistos, criancas06Previstos, criancas712Previstas] = distribuidos;
        }
        const equivalentesBrutos = !temFaixasEtarias || servico === "refeitorio"
          ? demanda.equivalentesPrevistos
          : (((criancas06Previstas ?? 0) > 0 && demanda.equivalenciaInfantil06 === null)
            || ((criancas712Previstas ?? 0) > 0 && demanda.equivalenciaInfantil712 === null))
            ? null
            : (adultosPrevistos ?? 0)
              + (criancas06Previstas ?? 0) * (demanda.equivalenciaInfantil06 ?? 0)
              + (criancas712Previstas ?? 0) * (demanda.equivalenciaInfantil712 ?? 0);
        const equivalentes = equivalentesBrutos === null ? null : Math.min(equivalentesBrutos, pessoas).toFixed(3);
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
          observacoes: adesaoConfigurada === null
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
