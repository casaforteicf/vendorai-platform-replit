import { and, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import {
  abAlertasTable,
  abBriffingPrevisoesTable,
  abEstoqueSaldosTable,
  abFichasTecnicasTable,
  abOcupacaoDiariaTable,
  abOrdensCompraTable,
  abParametrosTable,
  abSobrasTable,
  insumosTable,
} from "@workspace/db";
import { withTenantTx } from "../lib/ab/escopo.js";
import {
  SERVICOS_ALIMENTACAO,
  calcularDemandaServico,
} from "../lib/ab/demanda.js";
import { consolidarConfiguracao, numeroParametro, percentualParaFracao } from "../lib/ab/parametros.js";

/**
 * Inteligência do restaurante para o VENDI existente.
 *
 * Não é um agente novo: são funções determinísticas que o registry de
 * ferramentas do Vendi expõe (`restaurant.*`). A IA usa os números daqui para
 * explicar e priorizar; ela não calcula CMV nem quantidade de compra "de
 * cabeça". Toda resposta carrega `evidencias` (tabela/origem/período).
 */

export type Periodo = { inicio: string; fim: string };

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

async function configDoTenant(tx: Parameters<Parameters<typeof withTenantTx>[1]>[0], tenantId: string) {
  const linhas = await tx
    .select({ chave: abParametrosTable.chave, servico: abParametrosTable.servico, valor: abParametrosTable.valor })
    .from(abParametrosTable)
    .where(eq(abParametrosTable.tenantId, tenantId));
  return consolidarConfiguracao(linhas);
}

/** Visão do dia: ocupação, demanda, estoque, compras, desperdício e alertas. */
export async function getRestaurantOverview(tenantId: string) {
  const hoje = hojeISO();
  return withTenantTx(tenantId, async (tx) => {
    const config = await configDoTenant(tx, tenantId);
    const [ocupacao] = await tx.select().from(abOcupacaoDiariaTable)
      .where(and(eq(abOcupacaoDiariaTable.tenantId, tenantId), eq(abOcupacaoDiariaTable.data, hoje))).limit(1);
    const previsoes = await tx.select().from(abBriffingPrevisoesTable)
      .where(and(eq(abBriffingPrevisoesTable.tenantId, tenantId), eq(abBriffingPrevisoesTable.data, hoje)));
    const saldos = await tx.select().from(abEstoqueSaldosTable).where(eq(abEstoqueSaldosTable.tenantId, tenantId));
    const insumos = await tx.select({ id: insumosTable.id, nome: insumosTable.nome, preco: insumosTable.precoUnitario }).from(insumosTable)
      .where(eq(insumosTable.tenantId, tenantId));
    const compras = await tx.select().from(abOrdensCompraTable)
      .where(and(
        eq(abOrdensCompraTable.tenantId, tenantId),
        inArray(abOrdensCompraTable.status, ["sugerida", "aprovada", "pendente_entrega", "parcialmente_recebida"]),
      ));
    const sobras = await tx.select().from(abSobrasTable)
      .where(and(eq(abSobrasTable.tenantId, tenantId), gte(abSobrasTable.data, diasAtras(hoje, 6))));
    const alertas = await tx.select().from(abAlertasTable)
      .where(and(eq(abAlertasTable.tenantId, tenantId), eq(abAlertasTable.situacao, "aberto")))
      .orderBy(desc(abAlertasTable.ultimaDeteccao))
      .limit(50);
    const fichasPendentes = await tx.select({ total: sql<number>`count(*)::int` })
      .from(abFichasTecnicasTable)
      .where(and(eq(abFichasTecnicasTable.tenantId, tenantId), inArray(abFichasTecnicasTable.status, ["pendente", "rascunho"])));

    const precoPorInsumo = new Map(insumos.map((item) => [item.id, item.preco === null ? null : Number(item.preco)]));
    let valorEstoque = 0;
    let insumosSemPreco = 0;
    for (const saldo of saldos) {
      const preco = precoPorInsumo.get(saldo.insumoId);
      if (preco === null || preco === undefined) insumosSemPreco += 1;
      else valorEstoque += Number(saldo.saldoAtual) * preco;
    }

    const demanda = SERVICOS_ALIMENTACAO.map((servico) => {
      const previsao = previsoes.find((item) => item.servico === servico);
      if (!ocupacao) return { servico, atendimentos: previsao?.ocupacao ?? null, fonte: previsao ? "confirmada" : "sem_dados" };
      const incluirFuncionarios = config.valores["demanda.aplicar_funcionarios"] === true
        || config.porServico[servico]?.["demanda.aplicar_funcionarios"] === true;
      const calculada = calcularDemandaServico({
        adultos: ocupacao.adultos ?? 0,
        criancas: ocupacao.criancas ?? 0,
        criancas06: ocupacao.criancas06 ?? null,
        criancas712: ocupacao.criancas712 ?? null,
        eventos: ocupacao.eventos ?? 0,
        visitantes: numeroParametro(config, "demanda.visitantes_padrao") ?? 0,
        funcionarios: incluirFuncionarios || servico === "refeitorio"
          ? ocupacao.funcionarios ?? (numeroParametro(config, "demanda.funcionarios_refeicao") ?? 0)
          : 0,
      }, {
        servico,
        adesao: percentualParaFracao(numeroParametro(config, "demanda.adesao", servico)),
        equivalenciaInfantil: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil", servico)),
        equivalenciaInfantil06: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil_0_6", servico)),
        equivalenciaInfantil712: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil_7_12", servico)),
        margemSeguranca: percentualParaFracao(numeroParametro(config, "demanda.margem_seguranca", servico)),
      });
      return {
        servico,
        atendimentos: previsao?.ocupacao ?? (calculada.pessoasPrevistas === null ? null : Math.round(calculada.pessoasPrevistas)),
        pessoasReais: calculada.pessoas,
        adultosEquivalentes: calculada.adultosEquivalentes,
        fonte: previsao ? "confirmada" : "calculada",
        pendencias: calculada.pendencias,
      };
    });

    return {
      data: hoje,
      ocupacao: ocupacao
        ? { adultos: ocupacao.adultos, criancas: ocupacao.criancas, uh: ocupacao.uh, funcionarios: ocupacao.funcionarios, eventos: ocupacao.eventos }
        : null,
      demanda,
      estoque: { valor: arredondar(valorEstoque), insumos: saldos.length, semPreco: insumosSemPreco },
      compras: {
        abertas: compras.filter((item) => item.status === "sugerida").length,
        aprovadasPendentes: compras.filter((item) => ["aprovada", "pendente_entrega", "parcialmente_recebida"].includes(item.status)).length,
      },
      desperdicio: { kg7d: arredondar(sobras.reduce((soma, item) => soma + Number(item.pesoKg), 0), 3), registros: sobras.length },
      fichasPendentes: Number(fichasPendentes[0]?.total ?? 0),
      alertas: alertas.map((item) => ({ chave: item.chave, gravidade: item.gravidade, titulo: item.titulo, recomendacao: item.recomendacao })),
      metaCmv: numeroParametro(config, "cmv.meta_percentual"),
      evidencias: {
        tabelas: ["ab_ocupacao_diaria", "ab_briffing_previsoes", "ab_estoque_saldos", "ab_ordens_compra", "ab_sobras", "ab_alertas"],
        periodo: { inicio: hoje, fim: hoje },
      },
    };
  });
}

/** Demanda consolidada por serviço em um período. */
export async function getRestaurantDemand(tenantId: string, periodo: Periodo) {
  return withTenantTx(tenantId, async (tx) => {
    const config = await configDoTenant(tx, tenantId);
    const ocupacoes = await tx.select().from(abOcupacaoDiariaTable)
      .where(and(
        eq(abOcupacaoDiariaTable.tenantId, tenantId),
        gte(abOcupacaoDiariaTable.data, periodo.inicio),
        lte(abOcupacaoDiariaTable.data, periodo.fim),
      ));
    const previsoes = await tx.select().from(abBriffingPrevisoesTable)
      .where(and(
        eq(abBriffingPrevisoesTable.tenantId, tenantId),
        gte(abBriffingPrevisoesTable.data, periodo.inicio),
        lte(abBriffingPrevisoesTable.data, periodo.fim),
      ));
    const porData = new Map(ocupacoes.map((item) => [item.data, item]));

    const servicos = SERVICOS_ALIMENTACAO.map((servico) => {
      let pessoas = 0;
      let equivalentes = 0;
      let diasSemDados = 0;
      let dias = 0;
      for (const ocupacao of porData.values()) {
        dias += 1;
        const inclusivo = config.valores["demanda.aplicar_funcionarios"] === true
          || config.porServico[servico]?.["demanda.aplicar_funcionarios"] === true;
        const demanda = calcularDemandaServico({
          adultos: ocupacao.adultos ?? 0,
          criancas: ocupacao.criancas ?? 0,
          eventos: ocupacao.eventos ?? 0,
          visitantes: numeroParametro(config, "demanda.visitantes_padrao") ?? 0,
          funcionarios: inclusivo || servico === "refeitorio"
            ? ocupacao.funcionarios ?? (numeroParametro(config, "demanda.funcionarios_refeicao") ?? 0)
            : 0,
        }, {
          servico,
          adesao: percentualParaFracao(numeroParametro(config, "demanda.adesao", servico)),
          equivalenciaInfantil: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil", servico)),
          margemSeguranca: percentualParaFracao(numeroParametro(config, "demanda.margem_seguranca", servico)),
        });
        pessoas += demanda.pessoas;
        equivalentes += demanda.adultosEquivalentes;
      }
      const confirmadas = previsoes.filter((item) => item.servico === servico);
      return {
        servico,
        diasComOcupacao: dias,
        pessoas: Math.round(pessoas),
        adultosEquivalentes: arredondar(equivalentes, 3),
        diasComPrevisao: confirmadas.length,
        atendimentosConfirmados: confirmadas.reduce((soma, item) => soma + item.ocupacao, 0),
        diasSemDados: 0,
      };
    });

    return {
      periodo,
      servicos,
      pendencias: servicos
        .filter((item) => item.diasComPrevisao === 0)
        .map((item) => `${item.servico}: sem previsão confirmada no período`),
      evidencias: { tabelas: ["ab_ocupacao_diaria", "ab_briffing_previsoes", "ab_parametros"], periodo },
    };
  });
}

/**
 * Recomendações determinísticas do Vendi para o restaurante.
 * Cada recomendação nasce de um alerta/recomendação já calculada — sem texto
 * livre inventado.
 */
export async function getRestaurantRecommendations(tenantId: string) {
  const overview = await getRestaurantOverview(tenantId);
  const recomendacoes = overview.alertas.map((alerta) => ({
    prioridade: alerta.gravidade,
    origem: alerta.chave,
    titulo: alerta.titulo,
    acao: alerta.recomendacao,
  }));

  if (overview.fichasPendentes > 0) {
    recomendacoes.push({
      prioridade: "alto",
      origem: "fichas_pendentes",
      titulo: `${overview.fichasPendentes} ficha(s) técnica(s) pendente(s)`,
      acao: "Importar os documentos originais e validar ingredientes/rendimento antes de gerar compra automática.",
    });
  }
  if (overview.estoque.semPreco > 0) {
    recomendacoes.push({
      prioridade: "medio",
      origem: "estoque_sem_preco",
      titulo: `${overview.estoque.semPreco} insumo(s) sem preço`,
      acao: "Atualizar o preço unitário para o CMV e o valor de estoque ficarem completos.",
    });
  }
  if (overview.ocupacao === null) {
    recomendacoes.push({
      prioridade: "alto",
      origem: "ocupacao",
      titulo: "Ocupação de hoje não informada",
      acao: "Importar ou lançar a ocupação para calcular a produção e a compra de hoje.",
    });
  }

  return {
    data: overview.data,
    recomendacoes,
    resumo: {
      criticos: recomendacoes.filter((item) => item.prioridade === "critico").length,
      altos: recomendacoes.filter((item) => item.prioridade === "alto").length,
      medios: recomendacoes.filter((item) => item.prioridade === "medio").length,
    },
    evidencias: overview.evidencias,
  };
}
