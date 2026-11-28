import { Router, type IRouter } from "express";
import { and, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import {
  abBriffingPrevisoesTable,
  abCardapioItensTable,
  abCardapiosTable,
  abEstoqueAvaliacoesTable,
  abEstoqueSaldosTable,
  abFichasTecnicasTable,
  abOcupacaoDiariaTable,
  abOrdensCompraTable,
  abParametrosTable,
  abProducaoOrdensTable,
  abRecebimentosTable,
  abSobrasTable,
  insumosTable,
} from "@workspace/db";
import { abAllowed, withTenantTx } from "../lib/ab/escopo.js";
import { getRestaurantRecommendations } from "../services/restaurant-intelligence.js";
import { calcularDemandaServico, SERVICOS_ALIMENTACAO } from "../lib/ab/demanda.js";
import { consolidarConfiguracao, numeroParametro, percentualParaFracao } from "../lib/ab/parametros.js";

const router: IRouter = Router();

/**
 * Dashboard gerencial do restaurante.
 *
 * Cada bloco informa `disponivel` e, quando indisponível, o MOTIVO. É melhor um
 * indicador "não apurado" com explicação do que um número inventado. As séries
 * dos gráficos saem das mesmas tabelas dos módulos — nada é mock.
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

router.get("/tenants/:tenantId/ab/dashboard", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const hoje = hojeISO();
  const inicioMes = `${hoje.slice(0, 7)}-01`;

  try {
    const dados = await withTenantTx(tenantId, async (tx) => {
      const parametros = await tx
        .select({ chave: abParametrosTable.chave, servico: abParametrosTable.servico, valor: abParametrosTable.valor })
        .from(abParametrosTable)
        .where(eq(abParametrosTable.tenantId, tenantId));
      const config = consolidarConfiguracao(parametros);

      const [ocupacaoHoje] = await tx.select().from(abOcupacaoDiariaTable)
        .where(and(eq(abOcupacaoDiariaTable.tenantId, tenantId), eq(abOcupacaoDiariaTable.data, hoje))).limit(1);

      const previsoesHoje = await tx.select().from(abBriffingPrevisoesTable)
        .where(and(eq(abBriffingPrevisoesTable.tenantId, tenantId), eq(abBriffingPrevisoesTable.data, hoje)));

      const ocupacoes14 = await tx.select().from(abOcupacaoDiariaTable)
        .where(and(
          eq(abOcupacaoDiariaTable.tenantId, tenantId),
          gte(abOcupacaoDiariaTable.data, diasAtras(hoje, 13)),
          lte(abOcupacaoDiariaTable.data, hoje),
        ));
      const previsoes14 = await tx.select().from(abBriffingPrevisoesTable)
        .where(and(
          eq(abBriffingPrevisoesTable.tenantId, tenantId),
          gte(abBriffingPrevisoesTable.data, diasAtras(hoje, 13)),
          lte(abBriffingPrevisoesTable.data, hoje),
        ));

      const saldos = await tx.select().from(abEstoqueSaldosTable).where(eq(abEstoqueSaldosTable.tenantId, tenantId));
      const insumos = await tx.select({ id: insumosTable.id, preco: insumosTable.precoUnitario }).from(insumosTable)
        .where(eq(insumosTable.tenantId, tenantId));
      const ordens = await tx.select().from(abOrdensCompraTable)
        .where(and(
          eq(abOrdensCompraTable.tenantId, tenantId),
          inArray(abOrdensCompraTable.status, ["sugerida", "aprovada", "pendente_entrega", "parcialmente_recebida"]),
        ));
      const producaoHoje = await tx.select().from(abProducaoOrdensTable)
        .where(and(eq(abProducaoOrdensTable.tenantId, tenantId), eq(abProducaoOrdensTable.data, hoje)));
      const menusHoje = await tx.select().from(abCardapiosTable)
        .where(and(eq(abCardapiosTable.tenantId, tenantId), eq(abCardapiosTable.data, hoje), eq(abCardapiosTable.ativo, true)));
      const menuIds = menusHoje.map((item) => item.id);
      const itensMenuHoje = menuIds.length
        ? await tx.select().from(abCardapioItensTable).where(and(eq(abCardapioItensTable.tenantId, tenantId), inArray(abCardapioItensTable.cardapioId, menuIds)))
        : [];
      const fichas = await tx.select().from(abFichasTecnicasTable).where(eq(abFichasTecnicasTable.tenantId, tenantId));
      const sobras14 = await tx.select().from(abSobrasTable)
        .where(and(eq(abSobrasTable.tenantId, tenantId), gte(abSobrasTable.data, diasAtras(hoje, 13))));
      const avaliacoesMes = await tx.select().from(abEstoqueAvaliacoesTable)
        .where(and(
          eq(abEstoqueAvaliacoesTable.tenantId, tenantId),
          gte(abEstoqueAvaliacoesTable.data, inicioMes),
          lte(abEstoqueAvaliacoesTable.data, hoje),
        ))
        .orderBy(desc(abEstoqueAvaliacoesTable.data));
      const previsoesMes = await tx.select({ total: sql<number>`coalesce(sum(${abBriffingPrevisoesTable.ocupacao}), 0)::int` })
        .from(abBriffingPrevisoesTable)
        .where(and(
          eq(abBriffingPrevisoesTable.tenantId, tenantId),
          gte(abBriffingPrevisoesTable.data, inicioMes),
          lte(abBriffingPrevisoesTable.data, hoje),
        ));
      const recebimentosMes = await tx.select().from(abRecebimentosTable)
        .where(and(
          eq(abRecebimentosTable.tenantId, tenantId),
          eq(abRecebimentosTable.status, "aprovado"),
          gte(abRecebimentosTable.createdAt, new Date(`${inicioMes}T00:00:00Z`)),
        ));
      return {
        config, ocupacaoHoje, previsoesHoje, ocupacoes14, previsoes14, saldos, insumos,
        ordens, producaoHoje, menusHoje, itensMenuHoje, fichas, sobras14, avaliacoesMes, recebimentosMes,
        refeicoesMes: Number(previsoesMes[0]?.total ?? 0),
      };
    });

    const precoPorInsumo = new Map(dados.insumos.map((item) => [item.id, item.preco === null ? null : Number(item.preco)]));

    // ── Ocupação e demanda de hoje ───────────────────────────────────────
    const ocupacao = dados.ocupacaoHoje
      ? {
          adultos: dados.ocupacaoHoje.adultos,
          criancas: dados.ocupacaoHoje.criancas,
          uh: dados.ocupacaoHoje.uh,
          chegadas: dados.ocupacaoHoje.chegadas,
          saidas: dados.ocupacaoHoje.saidas,
          funcionarios: dados.ocupacaoHoje.funcionarios,
          eventos: dados.ocupacaoHoje.eventos,
          hospedes: (dados.ocupacaoHoje.adultos ?? 0) + (dados.ocupacaoHoje.criancas ?? 0),
        }
      : null;

    const demandaPorServico = SERVICOS_ALIMENTACAO.map((servico) => {
      const previsao = dados.previsoesHoje.find((item) => item.servico === servico);
      if (!dados.ocupacaoHoje) {
        return {
          servico,
          fonte: "sem_ocupacao" as const,
          pessoasReais: null,
          adultosEquivalentes: null,
          atendimentosPrevistos: previsao?.ocupacao ?? null,
          confirmado: Boolean(previsao),
        };
      }
      const incluirFuncionarios = dados.config.valores["demanda.aplicar_funcionarios"] === true
        || dados.config.porServico[servico]?.["demanda.aplicar_funcionarios"] === true;
      const demanda = calcularDemandaServico({
        adultos: dados.ocupacaoHoje.adultos ?? 0,
        criancas: dados.ocupacaoHoje.criancas ?? 0,
        eventos: dados.ocupacaoHoje.eventos ?? 0,
        visitantes: numeroParametro(dados.config, "demanda.visitantes_padrao") ?? 0,
        funcionarios: incluirFuncionarios || servico === "refeitorio"
          ? dados.ocupacaoHoje.funcionarios ?? (numeroParametro(dados.config, "demanda.funcionarios_refeicao") ?? 0)
          : 0,
      }, {
        servico,
        adesao: percentualParaFracao(numeroParametro(dados.config, "demanda.adesao", servico)),
        equivalenciaInfantil: percentualParaFracao(numeroParametro(dados.config, "demanda.equivalencia_infantil", servico)),
        margemSeguranca: percentualParaFracao(numeroParametro(dados.config, "demanda.margem_seguranca", servico)),
      });
      return {
        servico,
        fonte: previsao ? "confirmada" as const : demanda.adesao === null ? "parametro_pendente" as const : "calculada" as const,
        pessoasReais: demanda.pessoas,
        adultosEquivalentes: demanda.adultosEquivalentes,
        atendimentosPrevistos: previsao?.ocupacao ?? (demanda.pessoasPrevistas === null ? null : Math.round(demanda.pessoasPrevistas)),
        confirmado: Boolean(previsao),
      };
    });

    // ── Estoque e compras ───────────────────────────────────────────────
    let valorEstoque = 0;
    let insumosSemPreco = 0;
    for (const saldo of dados.saldos) {
      const preco = precoPorInsumo.get(saldo.insumoId);
      if (preco === null || preco === undefined) { insumosSemPreco += 1; continue; }
      valorEstoque += Number(saldo.saldoAtual) * preco;
    }

    const compras = {
      abertas: dados.ordens.filter((item) => item.status === "sugerida").length,
      aprovadas: dados.ordens.filter((item) => ["aprovada", "pendente_entrega", "parcialmente_recebida"].includes(item.status)).length,
      aguardandoEntrega: dados.ordens.filter((item) => ["pendente_entrega", "parcialmente_recebida"].includes(item.status)).length,
      recebimentosMes: dados.recebimentosMes.length,
      valorEstimadoMes: Math.round(dados.recebimentosMes.reduce((soma, item) => {
        const preco = item.insumoId ? precoPorInsumo.get(item.insumoId) : null;
        return preco === null || preco === undefined ? soma : soma + Number(item.quantidade) * preco;
      }, 0) * 100) / 100,
    };

    // ── CMV ─────────────────────────────────────────────────────────────
    const avaliacoes = [...dados.avaliacoesMes].sort((a, b) => a.data.localeCompare(b.data));
    const inicial = avaliacoes[0] ?? null;
    const final = avaliacoes[avaliacoes.length - 1] ?? null;
    const comprasMes = dados.recebimentosMes.reduce((soma, item) => {
      const preco = item.insumoId ? precoPorInsumo.get(item.insumoId) : null;
      return preco === null || preco === undefined ? soma : soma + Number(item.quantidade) * preco;
    }, 0);
    const cmvMes = inicial && final ? Number(inicial.valorTotal) + comprasMes - Number(final.valorTotal) : null;
    const meta = numeroParametro(dados.config, "cmv.meta_percentual");
    const custoPorRefeicao = cmvMes !== null && dados.refeicoesMes > 0
      ? Math.round((cmvMes / dados.refeicoesMes) * 100) / 100
      : null;

    // ── Produção e cardápio ─────────────────────────────────────────────
    const fichasPorId = new Map(dados.fichas.map((item) => [item.id, item]));
    const pratosSemFicha = dados.itensMenuHoje.filter((item) => {
      const ficha = fichasPorId.get(item.fichaId);
      return !ficha || ["pendente", "rascunho"].includes(ficha.status);
    }).length;

    const producao = {
      ordens: dados.producaoHoje.length,
      planejadas: dados.producaoHoje.filter((item) => item.status === "planejada").length,
      emAndamento: dados.producaoHoje.filter((item) => ["liberada", "em_preparacao", "em_coccao", "em_finalizacao"].includes(item.status)).length,
      concluidas: dados.producaoHoje.filter((item) => item.status === "concluida").length,
      cardapios: dados.menusHoje.length,
      pratos: dados.itensMenuHoje.length,
      pratosSemFicha,
    };

    // ── Séries ──────────────────────────────────────────────────────────
    const dias14 = Array.from({ length: 14 }, (_, indice) => diasAtras(hoje, 13 - indice));
    const serieOcupacao = dias14.map((data) => {
      const registro = dados.ocupacoes14.find((item) => item.data === data);
      return {
        data,
        hospedes: registro ? (registro.adultos ?? 0) + (registro.criancas ?? 0) : null,
        uh: registro?.uh ?? null,
      };
    });
    const serieDemanda = dias14.map((data) => ({
      data,
      atendimentos: dados.previsoes14.filter((item) => item.data === data).reduce((soma, item) => soma + item.ocupacao, 0),
      diasComPrevisao: dados.previsoes14.filter((item) => item.data === data).length,
    }));
    const serieDesperdicio = dias14.map((data) => ({
      data,
      kg: Math.round(dados.sobras14.filter((item) => item.data === data).reduce((soma, item) => soma + Number(item.pesoKg), 0) * 1000) / 1000,
    }));
    const serieCmv = avaliacoes.map((item) => ({ data: item.data, valor: Number(item.valorTotal) }));
    const desperdicio14 = dados.sobras14.reduce((soma, item) => soma + Number(item.pesoKg), 0);

    // ── Equipe ──────────────────────────────────────────────────────────
    // Quantidade real de pessoas escaladas hoje; necessidade fica pendente
    // enquanto não houver produtividade por função parametrizada.
    const equipe = await withTenantTx(tenantId, async (tx) => {
      const escalados = await tx.execute(sql`
        SELECT count(*)::int AS total FROM ab_equipe
         WHERE tenant_id = ${tenantId} AND ativo = true
           AND dias_semana::jsonb @> to_jsonb(${new Date(`${hoje}T12:00:00Z`).getUTCDay()}::int)
      `);
      const total = ((escalados as { rows?: Array<{ total: number }> }).rows ?? [])[0]?.total ?? 0;
      return { escaladosHoje: total, necessidade: null };
    });

    return res.json({
      data: hoje,
      ocupacao,
      demandaPorServico,
      estoque: {
        valor: Math.round(valorEstoque * 100) / 100,
        insumosComSaldo: dados.saldos.length,
        insumosSemPreco,
        fonte: "ab_estoque_saldos × preço do insumo",
      },
      compras,
      cmv: {
        valorMes: cmvMes === null ? null : Math.round(cmvMes * 100) / 100,
        meta,
        percentual: null,
        motivoPercentual: "Depende de receita atribuível configurada por pensionamento.",
        custoPorRefeicao,
        custoPorHospedeDia: cmvMes !== null && ocupacao?.hospedes ? Math.round((cmvMes / ocupacao.hospedes) * 100) / 100 : null,
        serie: serieCmv,
      },
      producao,
      desperdicio: {
        kg14: Math.round(desperdicio14 * 1000) / 1000,
        serie: serieDesperdicio,
      },
      equipe,
      series: { ocupacao: serieOcupacao, demanda: serieDemanda },
      indicadoresIndisponiveis: [
        ...(avaliacoes.length === 0 ? ["CMV do mês: sem avaliação de estoque registrada."] : []),
        "CMV %: requer receita atribuível por pensionamento.",
        "Equipe necessária: requer produtividade por função parametrizada.",
        "Receita atribuída: requer valor por pensionamento em Configurações.",
      ],
    });
  } catch (error) {
    console.error("[ab-dashboard]", error);
    return res.status(500).json({ error: "Não foi possível montar o dashboard" });
  }
});

router.get("/tenants/:tenantId/ab/recomendacoes", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const recomendacoes = await getRestaurantRecommendations(tenantId);
    return res.json(recomendacoes);
  } catch (error) {
    console.error("[ab-dashboard] recomendacoes", error);
    return res.status(500).json({ error: "Não foi possível gerar as recomendações" });
  }
});

export default router;
