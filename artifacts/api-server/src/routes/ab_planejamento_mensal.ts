import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { alinharPrevisoes, usaOcupacaoDoDia } from "../lib/ab/ocupacao-aj.js";
import { Router, type IRouter } from "express";
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abBriffingPrevisoesTable,
  abCardapioItensTable,
  abCardapioMatrizItensTable,
  abCardapioMatrizesTable,
  abCardapiosTable,
  abEstoqueInsumosTable,
  abFichaInsumosTable,
  abFichasTecnicasTable,
  abOcupacaoDiariaTable,
  abOrdemCompraItensTable,
  abOrdensCompraTable,
  abParametrosTable,
  insumosTable,
} from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import {
  SERVICOS_ALIMENTACAO,
  calcularDemandaServico,
} from "../lib/ab/demanda.js";
import {
  consolidarConfiguracao,
  numeroParametro, booleanoParametro,
  percentualParaFracao,
} from "../lib/ab/parametros.js";
import { distribuirMensal, semanaDe } from "../lib/ab/planejamento-mensal.js";
import { quantidadeComprada, quantidadeNaUnidadeDoInsumo } from "../lib/ab/comprado-custo.js";
import { diaSemanaISO, entradaDemandaDoServico } from "../lib/ab/quantitativo-cardapio.js";
import { classificarInsumo } from "../lib/ab/categorias-insumo.js";

const router: IRouter = Router();
const dataISO = z.iso.date();

/**
 * Planejamento mensal do restaurante.
 *
 *  1. previsão de hóspedes do mês separada da presença real;
 *  2. briefings diários por serviço, derivados da previsão;
 *  3. plano de compras do período: receita × hóspedes − estoque − pedidos
 *     em aberto, com segurança e rateio por semana/dia.
 *
 * A previsão NUNCA sobrescreve presença real; o briefing não sobrescreve
 * previsão aprovada sem `sobrescrever=true`.
 */

function parametrosDemanda(config: any, servico: string) {
  return {
    servico: servico as (typeof SERVICOS_ALIMENTACAO)[number],
    adesao: percentualParaFracao(numeroParametro(config, "demanda.adesao", servico)),
    equivalenciaInfantil: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil", servico)),
    equivalenciaInfantil06: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil_0_6", servico)),
    equivalenciaInfantil712: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil_7_12", servico)),
    margemSeguranca: percentualParaFracao(numeroParametro(config, "demanda.margem_seguranca", servico)),
  };
}

async function carregarConfig(tx: any, tenantId: string) {
  const linhas = await tx
    .select({ chave: abParametrosTable.chave, servico: abParametrosTable.servico, valor: abParametrosTable.valor })
    .from(abParametrosTable)
    .where(eq(abParametrosTable.tenantId, tenantId));
  return consolidarConfiguracao(linhas);
}

function diasDoPeriodo(inicio: string, fim: string): string[] {
  const dias: string[] = [];
  const cursor = new Date(`${inicio}T12:00:00Z`);
  const limite = new Date(`${fim}T12:00:00Z`);
  while (cursor <= limite && dias.length < 366) {
    dias.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dias;
}

function mesValido(mes: string): { inicio: string; fim: string } {
  const total = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
  return { inicio: `${mes}-01`, fim: `${mes}-${String(total).padStart(2, "0")}` };
}

// ─── 1) Previsão mensal de hóspedes ─────────────────────────────────────────
router.post("/tenants/:tenantId/ab/planejamento/previsao-mensal", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const parsed = z.object({
    mes: z.string().regex(/^\d{4}-\d{2}$/),
    adultos: z.number().int().min(0).max(1_000_000),
    criancas: z.number().int().min(0).max(1_000_000),
    uh: z.number().int().min(0).max(1_000_000).nullable().optional(),
    fatorFimSemana: z.number().min(1).max(3).optional(),
    sobrescrever: z.boolean().optional().default(false),
  }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Previsão inválida", fields: camposInvalidos(parsed.error) });

  let distribuicao;
  try {
    distribuicao = distribuirMensal({
      mes: parsed.data.mes,
      adultos: parsed.data.adultos,
      criancas: parsed.data.criancas,
      uh: parsed.data.uh ?? null,
      fatorFimSemana: parsed.data.fatorFimSemana,
    });
  } catch (erro) {
    return res.status(422).json({ error: erro instanceof Error ? erro.message : "Mês inválido" });
  }

  const { inicio, fim } = mesValido(parsed.data.mes);
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const existentes = await tx
        .select()
        .from(abOcupacaoDiariaTable)
        .where(and(
          eq(abOcupacaoDiariaTable.tenantId, tenantId),
          gte(abOcupacaoDiariaTable.data, inicio),
          lte(abOcupacaoDiariaTable.data, fim),
        ));
      const porData = new Map(existentes.map((item) => [item.data, item]));
      let gravados = 0;
      const preservados: string[] = [];

      for (const dia of distribuicao.dias) {
        const atual = porData.get(dia.data);
        const jaTemPrevisao = atual && (atual.previsaoAdultos !== null || atual.previsaoCriancas !== null);
        if (jaTemPrevisao && !parsed.data.sobrescrever) {
          preservados.push(dia.data);
          continue;
        }
        await tx.insert(abOcupacaoDiariaTable).values({
          tenantId,
          data: dia.data,
          previsaoAdultos: dia.adultos,
          previsaoCriancas: dia.criancas,
          previsaoUh: dia.uh,
          atualizadoPor: req.user?.sub ?? null,
        }).onConflictDoUpdate({
          target: [abOcupacaoDiariaTable.tenantId, abOcupacaoDiariaTable.data],
          set: {
            previsaoAdultos: dia.adultos,
            previsaoCriancas: dia.criancas,
            previsaoUh: dia.uh,
            atualizadoPor: req.user?.sub ?? null,
            updatedAt: new Date(),
          },
        });
        gravados += 1;
      }
      return { gravados, preservados };
    });

    return res.json({
      mes: parsed.data.mes,
      totais: distribuicao.totais,
      dias: distribuicao.dias,
      avisos: distribuicao.avisos,
      gravados: resultado.gravados,
      preservados: resultado.preservados.length,
      preservadosDatas: resultado.preservados.slice(0, 10),
    });
  } catch (erro) {
    console.error("[ab-planejamento-mensal] previsao", erro);
    return res.status(500).json({ error: "Não foi possível salvar a previsão mensal" });
  }
});

// ─── 2) Briefings do período a partir da previsão ───────────────────────────
router.post("/tenants/:tenantId/ab/planejamento/briefings-periodo", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const parsed = z.object({
    dataInicio: dataISO,
    dataFim: dataISO,
    servicos: z.array(z.enum(SERVICOS_ALIMENTACAO)).min(1).max(9).optional(),
    sobrescrever: z.boolean().optional().default(false),
  }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Período inválido", fields: camposInvalidos(parsed.error) });
  if (parsed.data.dataFim < parsed.data.dataInicio) return res.status(422).json({ error: "Data final menor que a inicial" });
  if (diasDoPeriodo(parsed.data.dataInicio, parsed.data.dataFim).length > 62) {
    return res.status(422).json({ error: "Período máximo de 62 dias por vez." });
  }

  const servicos = parsed.data.servicos ?? [...SERVICOS_ALIMENTACAO];
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const aj=await usaOcupacaoDoDia(tx,tenantId);
      const config = await carregarConfig(tx, tenantId);
      const ocupacoes = await tx.select().from(abOcupacaoDiariaTable).where(and(
        eq(abOcupacaoDiariaTable.tenantId, tenantId),
        gte(abOcupacaoDiariaTable.data, parsed.data.dataInicio),
        lte(abOcupacaoDiariaTable.data, parsed.data.dataFim),
      ));
      const previsoes = await tx.select().from(abBriffingPrevisoesTable).where(and(
        eq(abBriffingPrevisoesTable.tenantId, tenantId),
        gte(abBriffingPrevisoesTable.data, parsed.data.dataInicio),
        lte(abBriffingPrevisoesTable.data, parsed.data.dataFim),
      ));
      const ocupacaoPorData = new Map(ocupacoes.map((item) => [item.data, item]));
      const chave = (data: string, servico: string) => `${data}|${servico}`;
      const existentePorChave = new Map(previsoes.map((item) => [chave(item.data, item.servico), item]));

      let criadas = 0;
      let preservadas = 0;
      let semDados = 0;
      const parametroPendente = new Set<string>();
      const dias = diasDoPeriodo(parsed.data.dataInicio, parsed.data.dataFim);

      for (const data of dias) {
        const ocupacao = ocupacaoPorData.get(data);
        const adultos = ocupacao?.adultos ?? ocupacao?.previsaoAdultos ?? null;
        const criancas = ocupacao?.criancas ?? ocupacao?.previsaoCriancas ?? null;
        if (adultos === null && criancas === null && !aj) {
          semDados += 1;
          continue;
        }
        for (const servico of servicos) {
          const existente = existentePorChave.get(chave(data, servico));
          if (existente && !parsed.data.sobrescrever) {
            preservadas += 1;
            continue;
          }
          const baseDia=aj?entradaDemandaDoServico(ocupacao,servico,config,data):null;
          if(aj && !baseDia){semDados++;continue;}
          const demanda = calcularDemandaServico(baseDia??{
            adultos: adultos ?? 0,
            criancas: criancas ?? 0,
            criancas06: ocupacao?.criancas06 ?? null,
            criancas712: ocupacao?.criancas712 ?? null,
            eventos: ocupacao?.eventos ?? 0,
            visitantes: ocupacao?.visitantes ?? (numeroParametro(config, "demanda.visitantes_padrao") ?? 0),
            funcionarios: servico === "refeitorio"
              ? ocupacao?.funcionarios ?? (numeroParametro(config, "demanda.funcionarios_refeicao") ?? 0)
              : (booleanoParametro(config, "demanda.aplicar_funcionarios") === true ? ocupacao?.funcionarios ?? 0 : 0),
          }, {...parametrosDemanda(config, servico),...(aj?{adesao:1,margemSeguranca:0}:{})});

          if (demanda.pessoasPrevistas === null) {
            parametroPendente.add(servico);
            continue;
          }
          const pessoas = Math.round(demanda.pessoasPrevistas);
          let adultosPrevistos: number | null = null;
          let criancas06Previstas: number | null = null;
          let criancas712Previstas: number | null = null;
          const temFaixasEtarias = demanda.criancas06 !== null || demanda.criancas712 !== null;
          if (temFaixasEtarias) {
            const pesos = [demanda.adultos + demanda.visitantes + demanda.eventos + demanda.funcionarios, demanda.criancas06 ?? 0, demanda.criancas712 ?? 0];
            const pesoTotal = pesos.reduce((soma, valor) => soma + valor, 0);
            const quotas = pesoTotal > 0 ? pesos.map(valor => pessoas * valor / pesoTotal) : [pessoas, 0, 0];
            const distribuidos = quotas.map(Math.floor);
            const restante = pessoas - distribuidos.reduce((soma, valor) => soma + valor, 0);
            const ordem = quotas.map((quota, indice) => ({ indice, fracao: quota - Math.floor(quota) })).sort((a, b) => b.fracao - a.fracao);
            for (let indice = 0; indice < restante; indice += 1) {
              const alvo = ordem[indice % ordem.length]!.indice;
              distribuidos[alvo] = distribuidos[alvo]! + 1;
            }
            [adultosPrevistos, criancas06Previstas, criancas712Previstas] = distribuidos;
          }
          const equivalentesBrutos = !temFaixasEtarias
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
            createdBy: req.user?.sub ?? null,
            observacoes: "Gerado da previsão mensal",
          }).onConflictDoUpdate({
            target: [abBriffingPrevisoesTable.tenantId, abBriffingPrevisoesTable.data, abBriffingPrevisoesTable.servico],
            set: { ocupacao: pessoas, adultosEquivalentes: equivalentes, adultosPrevistos, criancas06Previstas, criancas712Previstas, updatedAt: new Date() },
          });
          criadas += 1;
        }
      }

      return {
        dias: dias.length,
        criadas,
        preservadas,
        semDados,
        parametroPendente: [...parametroPendente],
      };
    });

    return res.json({
      ...resultado,
      avisos: resultado.parametroPendente.length > 0
        ? [`Adesão não parametrizada para: ${resultado.parametroPendente.join(", ")}.`]
        : [],
    });
  } catch (erro) {
    console.error("[ab-planejamento-mensal] briefings", erro);
    return res.status(500).json({ error: "Não foi possível gerar os briefings" });
  }
});

// ─── 3) Plano de compras do mês ─────────────────────────────────────────────
router.get("/tenants/:tenantId/ab/planejamento/compras-mensal", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({
    mes: z.string().regex(/^\d{4}-\d{2}$/),
    estoqueSegurancaPercentual: z.coerce.number().min(0).max(50).optional(),
    dias: z.string().max(340).transform((valor) => valor.split(",")).pipe(z.array(dataISO).min(1).max(31)).optional(),
  }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Filtro inválido", fields: camposInvalidos(filtro.error) });
  const { inicio, fim } = mesValido(filtro.data.mes);
  const dias = filtro.data.dias ? [...new Set(filtro.data.dias)].sort() : null;
  if (dias?.some((data) => data < inicio || data > fim)) return res.status(422).json({ error: "As datas devem pertencer ao mês selecionado" });
  const segurancaPct = (filtro.data.estoqueSegurancaPercentual ?? 10) / 100;

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const menus = await tx.select().from(abCardapiosTable).where(and(
        eq(abCardapiosTable.tenantId, tenantId),
        eq(abCardapiosTable.ativo, true),
        gte(abCardapiosTable.data, inicio),
        lte(abCardapiosTable.data, fim),
        dias ? inArray(abCardapiosTable.data, dias) : undefined,
      ));
      const salvas = await tx.select().from(abBriffingPrevisoesTable).where(and(
        eq(abBriffingPrevisoesTable.tenantId, tenantId),
        gte(abBriffingPrevisoesTable.data, inicio),
        lte(abBriffingPrevisoesTable.data, fim),
        dias ? inArray(abBriffingPrevisoesTable.data, dias) : undefined,
      ));
      const previsoes = await alinharPrevisoes(tx,tenantId,salvas);
      const menuIds = menus.map((menu) => menu.id);
      const itens = menuIds.length
        ? await tx.select().from(abCardapioItensTable).where(and(
            eq(abCardapioItensTable.tenantId, tenantId),
            inArray(abCardapioItensTable.cardapioId, menuIds),
          ))
        : [];
      const fichaIds = [...new Set(itens.map((item) => item.fichaId))];
      const insumosFicha = fichaIds.length
        ? await tx.select().from(abFichaInsumosTable).where(and(
            eq(abFichaInsumosTable.tenantId, tenantId),
            inArray(abFichaInsumosTable.fichaId, fichaIds),
          ))
        : [];
      const saldos = await tx.select().from(abEstoqueInsumosTable).where(eq(abEstoqueInsumosTable.tenantId, tenantId));
      const catalogo = await tx.select().from(insumosTable).where(eq(insumosTable.tenantId, tenantId));
      // Comprados de fornecedor: entram no plano de compras do mês com a
      // mesma quantidade (porção × pax) e o insumo do catálogo.
      const matrizes = await tx
        .select()
        .from(abCardapioMatrizesTable)
        .where(and(
          eq(abCardapioMatrizesTable.tenantId, tenantId),
          eq(abCardapioMatrizesTable.finalidadeConfirmada, true),
          eq(abCardapioMatrizesTable.status, "confirmada"),
        ))
        .orderBy(sql`${abCardapioMatrizesTable.createdAt} DESC`);
      const matrizPorServico = new Map<string, typeof matrizes[number]>();
      for (const matriz of matrizes) if (!matrizPorServico.has(matriz.servico)) matrizPorServico.set(matriz.servico, matriz);
      const matrizIds = [...matrizPorServico.values()].map((matriz) => matriz.id);
      const comprados = matrizIds.length
        ? await tx.select().from(abCardapioMatrizItensTable).where(and(
            eq(abCardapioMatrizItensTable.tenantId, tenantId),
            inArray(abCardapioMatrizItensTable.matrizId, matrizIds),
            eq(abCardapioMatrizItensTable.comprado, true),
          ))
        : [];
      const ordens = await tx.select().from(abOrdensCompraTable).where(and(
        eq(abOrdensCompraTable.tenantId, tenantId),
        inArray(abOrdensCompraTable.status, ["aprovada", "pendente_entrega", "parcialmente_recebida"]),
      ));
      const ordemIds = ordens.map((ordem) => ordem.id);
      const itensOrdem = ordemIds.length
        ? await tx.select().from(abOrdemCompraItensTable).where(and(
            eq(abOrdemCompraItensTable.tenantId, tenantId),
            inArray(abOrdemCompraItensTable.ordemId, ordemIds),
          ))
        : [];

      const saldoPorInsumo = new Map<string, number>();
      for (const saldo of saldos) {
        saldoPorInsumo.set(saldo.insumoId, (saldoPorInsumo.get(saldo.insumoId) ?? 0) + Number(saldo.quantidade));
      }
      const pedidoPorInsumo = new Map<string, number>();
      for (const item of itensOrdem) {
        const pendente = Math.max(0, Number(item.quantidade) - Number(item.quantidadeRecebida));
        if (pendente > 0) pedidoPorInsumo.set(item.insumoId, (pedidoPorInsumo.get(item.insumoId) ?? 0) + pendente);
      }
      const catalogoPorId = new Map(catalogo.map((item) => [item.id, item]));
      const insumosPorFicha = new Map<string, typeof insumosFicha>();
      for (const insumo of insumosFicha) {
        const lista = insumosPorFicha.get(insumo.fichaId) ?? [];
        lista.push(insumo);
        insumosPorFicha.set(insumo.fichaId, lista);
      }

      type Acumulado = {
        chave: string;
        insumoId: string | null;
        insumoNome: string;
        unidade: string;
        necessario: number;
        comprados: number;
        dias: Set<string>;
        semanas: Map<string, number>;
      };
      const acumulado = new Map<string, Acumulado>();
      const diasComCardapio = new Set<string>();
      const servicosPendentes = new Set<string>();

      for (const previsao of previsoes) {
        if (previsao.ocupacao > 0 && !menus.some((menu) => menu.data === previsao.data && menu.servico === previsao.servico)) {
          servicosPendentes.add(`${previsao.data} · ${previsao.servico}: sem cardápio`);
        }
      }
      for (const menu of menus) {
        const previsao = previsoes.find((item) => item.data === menu.data && item.servico === menu.servico);
        if (!previsao) {
          servicosPendentes.add(`${menu.data} · ${menu.servico}: sem briefing`);
          continue;
        }
        if (previsao.ocupacao <= 0) continue;
        diasComCardapio.add(menu.data);
        const base = previsao.adultosEquivalentes == null ? previsao.ocupacao : Number(previsao.adultosEquivalentes);
        const semana = semanaDe(menu.data).rotulo;
        for (const item of itens.filter((linha) => linha.cardapioId === menu.id)) {
          const fator = Number(item.porcoesPorPax);
          if (!Number.isFinite(fator) || fator <= 0) continue;
          const ficha = insumosPorFicha.get(item.fichaId);
          if (!ficha?.length) servicosPendentes.add(`${menu.data} · ${menu.servico}: ficha sem insumos`);
          for (const insumo of ficha ?? []) {
            const quantidade = Number(insumo.quantidadePorPorcao) * fator * base * (Number(insumo.fatorCorrecao) || 1);
            const chave = `${insumo.insumoId ?? insumo.insumoNome}|${insumo.unidadeBase}`;
            const atual = acumulado.get(chave) ?? {
              chave,
              insumoId: insumo.insumoId,
              insumoNome: insumo.insumoNome,
              unidade: insumo.unidadeBase,
              necessario: 0,
              comprados: 0,
              dias: new Set<string>(),
              semanas: new Map<string, number>(),
            };
            atual.necessario += quantidade;
            atual.dias.add(menu.data);
            atual.semanas.set(semana, (atual.semanas.get(semana) ?? 0) + quantidade);
            acumulado.set(chave, atual);
          }
        }
      }

      const avisosComprados: string[] = [];
      for (const previsao of previsoes) {
        if (previsao.ocupacao <= 0) continue;
        const matriz = matrizPorServico.get(previsao.servico);
        if (!matriz) continue;
        const base = previsao.adultosEquivalentes == null ? previsao.ocupacao : Number(previsao.adultosEquivalentes);
        const dia = diaSemanaISO(previsao.data);
        const semana = semanaDe(previsao.data).rotulo;
        for (const item of comprados.filter((linha) => linha.matrizId === matriz.id)) {
          if (item.ativo === false) continue;
          if (item.diaSemana !== null && item.diaSemana !== dia) continue;
          const quantidade = quantidadeComprada(base, item.quantidadePorPax === null ? null : Number(item.quantidadePorPax));
          if (quantidade === null || quantidade <= 0) {
            avisosComprados.push(`${previsao.data} · ${previsao.servico}: ${item.item} sem porção por hóspede — fora da compra.`);
            continue;
          }
          const insumo = item.insumoId ? catalogoPorId.get(item.insumoId) : undefined;
          if (!insumo) {
            avisosComprados.push(`${previsao.data} · ${previsao.servico}: ${item.item} sem insumo no catálogo — fora da compra.`);
            continue;
          }
          const quantidadeBase = quantidadeNaUnidadeDoInsumo(quantidade, item.medida, insumo.unidade);
          if (quantidadeBase === null) {
            avisosComprados.push(`${previsao.data} · ${previsao.servico}: ${item.item} com unidade incompatível (${item.medida} × ${insumo.unidade}) — fora da compra.`);
            continue;
          }
          const chave = `${insumo.id}|${insumo.unidade}`;
          const atual = acumulado.get(chave) ?? {
            chave,
            insumoId: insumo.id,
            insumoNome: insumo.nome,
            unidade: insumo.unidade,
            necessario: 0,
            comprados: 0,
            dias: new Set<string>(),
            semanas: new Map<string, number>(),
          };
          atual.necessario += quantidadeBase;
          atual.comprados += quantidadeBase;
          atual.dias.add(previsao.data);
          atual.semanas.set(semana, (atual.semanas.get(semana) ?? 0) + quantidadeBase);
          acumulado.set(chave, atual);
        }
      }

      const porInsumo = [...acumulado.values()].map((item) => {
        const necessario = Number(item.necessario.toFixed(3));
        const estoque = item.insumoId ? Number((saldoPorInsumo.get(item.insumoId) ?? 0).toFixed(3)) : 0;
        const pedidos = item.insumoId ? Number((pedidoPorInsumo.get(item.insumoId) ?? 0).toFixed(3)) : 0;
        const seguranca = Number((necessario * segurancaPct).toFixed(3));
        const comprarBruto = Math.max(0, necessario + seguranca - estoque - pedidos);
        const cadastro = item.insumoId ? catalogoPorId.get(item.insumoId) : undefined;
        const classificacao = classificarInsumo(item.insumoNome, cadastro?.categoria, cadastro?.subcategoria);
        const unidadeCompativel = cadastro?.unidade === item.unidade;
        const embalagem = cadastro?.embalagemQuantidade ? Number(cadastro.embalagemQuantidade) : null;
        const minimo = cadastro?.quantidadeMinimaCompra ? Number(cadastro.quantidadeMinimaCompra) : null;
        let comprar = comprarBruto;
        if (embalagem && embalagem > 0) comprar = Math.ceil(comprar / embalagem) * embalagem;
        if (minimo && comprar > 0 && comprar < minimo) comprar = minimo;
        return {
          insumoId: item.insumoId,
          insumoNome: item.insumoNome,
          unidade: item.unidade,
          categoria: classificacao?.categoria ?? null,
          subcategoria: classificacao?.subcategoria ?? null,
          necessario,
          comprados: Number(item.comprados.toFixed(3)),
          estoque,
          pedidosEmAberto: pedidos,
          estoqueSeguranca: seguranca,
          comprar: Number(comprar.toFixed(4)),
          mediaDiaria: item.dias.size > 0 ? Number((necessario / item.dias.size).toFixed(3)) : 0,
          diasComDemanda: item.dias.size,
          porSemana: [...item.semanas.entries()]
            .map(([semana, quantidade]) => ({ semana, quantidade: Number(quantidade.toFixed(3)) }))
            .sort((a, b) => a.semana.localeCompare(b.semana)),
          catalogoPendente: !cadastro,
          unidadeCompativel,
        };
      }).sort((a, b) => b.comprar - a.comprar || a.insumoNome.localeCompare(b.insumoNome, "pt-BR"));

      const semanas = [...new Set(porInsumo.flatMap((item) => item.porSemana.map((semana) => semana.semana)))].sort();
      return {
        mes: filtro.data.mes,
        diasComCardapio: diasComCardapio.size,
        diasPendentes: dias?.filter((data) => !diasComCardapio.has(data)) ?? [],
        servicosPendentes: [...servicosPendentes].sort(),
        itens: porInsumo.length,
        semanas,
        porInsumo,
        totais: {
          necessario: Number(porInsumo.reduce((soma, item) => soma + item.necessario, 0).toFixed(3)),
          comprar: Number(porInsumo.reduce((soma, item) => soma + item.comprar, 0).toFixed(3)),
          semCatalogo: porInsumo.filter((item) => item.catalogoPendente).length,
        },
        metodo: "receita × hóspedes − estoque − pedidos em aberto + segurança; embalagem arredonda para cima",
        avisos: [
          ...(diasComCardapio.size === 0 ? ["Nenhum cardápio com previsão no mês. Gere os cardápios e os briefings primeiro."] : []),
          ...(porInsumo.some((item) => item.catalogoPendente) ? ["Insumos sem vínculo no catálogo não entram em ordem de compra; cadastre ou vincule."] : []),
          ...avisosComprados,
        ],
      };
    });
    return res.json(resultado);
  } catch (erro) {
    console.error("[ab-planejamento-mensal] compras", erro);
    return res.status(500).json({ error: "Não foi possível calcular as compras do mês" });
  }
});

export default router;

