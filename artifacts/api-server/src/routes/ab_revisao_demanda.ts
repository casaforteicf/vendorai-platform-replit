import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { Router, type IRouter } from "express";
import { and, eq, gte, lte } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abBriffingPrevisoesTable,
  abParametrosTable,
  abSobrasTable,
  insumosTable,
} from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import { consolidarConfiguracao, numeroParametro } from "../lib/ab/parametros.js";

const router: IRouter = Router();

/**
 * Revisão da demanda a partir das sobras.
 *
 * Não altera parâmetro nenhum: calcula o desperdício por serviço, compara com
 * a meta proporcional ao período e devolve uma SUGESTÃO de ajuste com
 * evidência. Quem decide aplicar é o gestor (parâmetros/produção).
 *
 * Metodologia:
 *  - kg por 100 atendimentos = kg de sobra ÷ pessoas previstas × 100;
 *  - custo por atendimento = custo da sobra ÷ pessoas previstas;
 *  - meta do período = meta mensal × dias do período ÷ 30;
 *  - tendência compara a metade recente com a metade anterior;
 *  - sugestão negativa (reduzir produção) só quando há meta e excesso,
 *    limitada a 15% para não “zerar” a produção por um dia atípico.
 */

function hojeISO(): string {
  const agora = new Date();
  return new Date(agora.getTime() - agora.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function diasAtras(iso: string, dias: number): string {
  const base = new Date(`${iso}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() - dias);
  return base.toISOString().slice(0, 10);
}

function arredondar(valor: number, casas = 2): number {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
}

const ROTULOS: Record<string, string> = {
  cafe_manha: "Café da manhã", lanche_manha: "Lanche da manhã", almoco: "Almoço",
  lanche_tarde: "Lanche da tarde", jantar: "Jantar", refeitorio: "Refeitório",
  evento: "Eventos", outro: "Sem serviço",
};

router.get("/tenants/:tenantId/ab/qualidade/revisao-demanda", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({
    dias: z.coerce.number().int().min(7).max(90).optional(),
  }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Filtro inválido", fields: camposInvalidos(filtro.error) });
  const dias = filtro.data.dias ?? 28;
  const fim = hojeISO();
  const inicio = diasAtras(fim, dias - 1);
  const meio = diasAtras(fim, Math.floor(dias / 2) - 1);

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const sobras = await tx.select().from(abSobrasTable).where(and(
        eq(abSobrasTable.tenantId, tenantId),
        gte(abSobrasTable.data, inicio),
        lte(abSobrasTable.data, fim),
      ));
      const previsoes = await tx.select().from(abBriffingPrevisoesTable).where(and(
        eq(abBriffingPrevisoesTable.tenantId, tenantId),
        gte(abBriffingPrevisoesTable.data, inicio),
        lte(abBriffingPrevisoesTable.data, fim),
      ));
      const parametros = await tx
        .select({ chave: abParametrosTable.chave, servico: abParametrosTable.servico, valor: abParametrosTable.valor })
        .from(abParametrosTable)
        .where(eq(abParametrosTable.tenantId, tenantId));
      const config = consolidarConfiguracao(parametros);
      const precos = await tx.select({ id: insumosTable.id, preco: insumosTable.precoUnitario })
        .from(insumosTable).where(eq(insumosTable.tenantId, tenantId));
      const precoPorInsumo = new Map(precos.map((item) => [item.id, item.preco === null ? null : Number(item.preco)]));

      const metaKg = numeroParametro(config, "desperdicio.meta_kg");
      const metaCusto = numeroParametro(config, "desperdicio.meta_custo");
      const fatorPeriodo = dias / 30;
      const metaKgPeriodo = metaKg === null ? null : arredondar(metaKg * fatorPeriodo, 3);
      const metaCustoPeriodo = metaCusto === null ? null : arredondar(metaCusto * fatorPeriodo, 2);

      const custoDe = (sobra: (typeof sobras)[number]) => {
        if (sobra.custoUnitario !== null && sobra.custoUnitario !== undefined) return Number(sobra.pesoKg) * Number(sobra.custoUnitario);
        const preco = sobra.insumoId ? precoPorInsumo.get(sobra.insumoId) : null;
        return preco === null || preco === undefined ? null : Number(sobra.pesoKg) * preco;
      };

      const porServico = new Map<string, {
        kg: number; kgRecente: number; kgAnterior: number; custo: number;
        custoSemPreco: number; pessoas: number; diasComSobra: Set<string>; registros: number;
      }>();
      for (const sobra of sobras) {
        if (sobra.aprovacaoStatus === "rejeitado") continue;
        const servico = sobra.servico ?? "outro";
        const atual = porServico.get(servico) ?? { kg: 0, kgRecente: 0, kgAnterior: 0, custo: 0, custoSemPreco: 0, pessoas: 0, diasComSobra: new Set<string>(), registros: 0 };
        const kg = Number(sobra.pesoKg);
        atual.kg += kg;
        atual.registros += 1;
        atual.diasComSobra.add(sobra.data);
        if (sobra.data >= meio) atual.kgRecente += kg; else atual.kgAnterior += kg;
        const custo = custoDe(sobra);
        if (custo === null) atual.custoSemPreco += kg; else atual.custo += custo;
        porServico.set(servico, atual);
      }
      for (const previsao of previsoes) {
        const atual = porServico.get(previsao.servico);
        if (atual) atual.pessoas += previsao.ocupacao;
      }

      const servicos = [...porServico.entries()].map(([servico, valor]) => {
        const kg100 = valor.pessoas > 0 ? arredondar((valor.kg / valor.pessoas) * 100, 3) : null;
        const custoPorAtendimento = valor.pessoas > 0 ? arredondar(valor.custo / valor.pessoas, 2) : null;
        const excesso = metaKgPeriodo === null ? null : arredondar(valor.kg - metaKgPeriodo, 3);
        const tendencia = valor.kgAnterior === 0
          ? (valor.kgRecente > 0 ? "subindo" : "estável")
          : valor.kgRecente > valor.kgAnterior * 1.1 ? "subindo" : valor.kgRecente < valor.kgAnterior * 0.9 ? "caindo" : "estável";
        let sugestaoPercentual: number | null = null;
        let motivo: string | null = null;
        if (metaKgPeriodo === null) {
          motivo = "Defina a meta de sobra (kg) para receber sugestão numérica.";
        } else if (metaKgPeriodo === 0) {
          motivo = "Meta de sobra é zero; qualquer sobra exige revisão da produção.";
          sugestaoPercentual = -10;
        } else if (excesso !== null && excesso > 0) {
          const proporcao = excesso / metaKgPeriodo;
          sugestaoPercentual = -Math.min(15, Math.max(5, Math.round(proporcao * 20)));
          motivo = `Sobra ${valor.kg.toFixed(2)} kg acima da meta proporcional (${metaKgPeriodo.toFixed(2)} kg).`;
        } else {
          motivo = "Sobra dentro da meta; mantenha a produção e reavalie semanalmente.";
        }
        return {
          servico,
          rotulo: ROTULOS[servico] ?? servico,
          kg: arredondar(valor.kg, 3),
          custo: arredondar(valor.custo, 2),
          kgSemPreco: arredondar(valor.custoSemPreco, 3),
          pessoas: valor.pessoas,
          registros: valor.registros,
          diasComSobra: valor.diasComSobra.size,
          kgPor100Atendimentos: kg100,
          custoPorAtendimento,
          tendencia,
          metaKgPeriodo,
          metaCustoPeriodo,
          excesso,
          sugestaoPercentual,
          motivo,
        };
      }).sort((a, b) => b.kg - a.kg);

      const porReceita = new Map<string, { nome: string; kg: number; custo: number; registros: number }>();
      for (const sobra of sobras) {
        if (sobra.aprovacaoStatus === "rejeitado") continue;
        const nome = sobra.insumoNome || "Sem nome";
        const atual = porReceita.get(nome) ?? { nome, kg: 0, custo: 0, registros: 0 };
        atual.kg += Number(sobra.pesoKg);
        atual.custo += custoDe(sobra) ?? 0;
        atual.registros += 1;
        porReceita.set(nome, atual);
      }

      const totalKg = arredondar(sobras.filter((s) => s.aprovacaoStatus !== "rejeitado").reduce((soma, s) => soma + Number(s.pesoKg), 0), 3);
      const totalCusto = arredondar(servicos.reduce((soma, item) => soma + item.custo, 0), 2);
      const avisos = [
        ...(sobras.length === 0 ? ["Nenhuma sobra registrada no período; registre as sobras para a revisão funcionar."] : []),
        ...(previsoes.length === 0 ? ["Sem briefings no período; o kg por 100 atendimentos fica indisponível."] : []),
        ...(metaKg === null ? ["Meta de sobra (kg) não configurada em Parâmetros."] : []),
        ...(servicos.some((item) => item.kgSemPreco > 0) ? ["Parte das sobras está sem custo unitário/preço; o custo está subestimado."] : []),
      ];

      return {
        periodo: { inicio, fim, dias },
        metas: { metaKgMensal: metaKg, metaCustoMensal: metaCusto, metaKgPeriodo, metaCustoPeriodo },
        totais: { kg: totalKg, custo: totalCusto },
        porServico: servicos,
        porReceita: [...porReceita.values()]
          .map((item) => ({ ...item, kg: arredondar(item.kg, 3), custo: arredondar(item.custo, 2) }))
          .sort((a, b) => b.kg - a.kg)
          .slice(0, 10),
        metodologia: "sobras aprovadas/pendentes (exclui rejeitadas) × briefings do período; meta mensal proporcional a dias/30",
        avisos,
      };
    });
    return res.json(resultado);
  } catch (erro) {
    console.error("[ab-revisao-demanda]", erro);
    return res.status(500).json({ error: "Não foi possível revisar a demanda pelas sobras" });
  }
});

export default router;
