import { documentoAgenda } from "../lib/ab/agenda-coluna.js";
import { quantidadeNaUnidadeDoInsumo } from "../lib/ab/comprado-custo.js";
import { alinharPrevisoes, usaOcupacaoDoDia, doHotel } from "../lib/ab/ocupacao-aj.js";
import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { Router, type IRouter } from "express";
import { z } from "zod";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import {
  abBriffingPrevisoesTable,
  abCardapioItensTable,
  abCardapiosTable,
  abDespesasRestauranteTable,
  abEquipamentosTable,
  abEstoqueAvaliacoesTable,
  abEstoqueInsumosTable,
  abExtrasConvocacoesTable,
  abFichasTecnicasTable,
  abOcupacaoDiariaTable,
  abOrdensCompraTable,
  abOrdemCompraItensTable,
  abParametrosTable,
  abProducaoOrdensTable,
  abProdutividadeFuncaoTable,
  abRecebimentosTable,
  abReceitaAtribuicaoTable,
  abSobrasTable,
  insumosTable,
} from "@workspace/db";
import { abAllowed, withTenantTx } from "../lib/ab/escopo.js";
import { getRestaurantRecommendations } from "../services/restaurant-intelligence.js";
import { entradaDemandaDoServico } from "../lib/ab/quantitativo-cardapio.js";
import { calcularDemandaServico, composicaoPrevista, SERVICOS_ALIMENTACAO } from "../lib/ab/demanda.js";
import { consolidarConfiguracao, numeroParametro, percentualParaFracao } from "../lib/ab/parametros.js";
import { diaAnterior, servicoUsaDiaAnterior } from "../lib/ab/ocupacao-servico.js";
import { calcularReceitaAtribuida, custoPorHospedeDia } from "../lib/ab/cmv.js";
import { dimensionarEquipe } from "../lib/ab/equipe.js";

const router: IRouter = Router();

/**
 * Dashboard gerencial do restaurante.
 *
 * Cada bloco informa `disponivel` e, quando indisponível, o MOTIVO. É melhor um
 * indicador "não apurado" com explicação do que um número inventado. As séries
 * dos gráficos saem das mesmas tabelas dos módulos — nada é mock.
 */

function diasAtras(iso: string, dias: number): string {
  const base = new Date(`${iso}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() - dias);
  return base.toISOString().slice(0, 10);
}

router.get("/tenants/:tenantId/ab/dashboard", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const hoje = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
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
      // A diária vale a partir das 15h: café/lanche da manhã/almoço de hoje
      // são dimensionados por quem dormiu ontem.
      const [ocupacaoOntem] = await tx.select().from(abOcupacaoDiariaTable)
        .where(and(eq(abOcupacaoDiariaTable.tenantId, tenantId), eq(abOcupacaoDiariaTable.data, diaAnterior(hoje)))).limit(1);

      const aj = await usaOcupacaoDoDia(tx, tenantId);
      const originaisHoje = await tx.select().from(abBriffingPrevisoesTable)
        .where(and(eq(abBriffingPrevisoesTable.tenantId, tenantId), eq(abBriffingPrevisoesTable.data, hoje)));

      const previsoesHoje = await alinharPrevisoes(tx, tenantId, originaisHoje, aj);
      // O alinhamento pode remover serviços sem base de ocupação.
      const ajusteHoje = previsoesHoje.reduce((n, x) => n + Number(x.ocupacao), 0)
        - originaisHoje.reduce((n, x) => n + Number(x.ocupacao), 0);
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

      const saldos = await tx.select().from(abEstoqueInsumosTable).where(eq(abEstoqueInsumosTable.tenantId, tenantId));
      const insumos = await tx.select({
        id: insumosTable.id,
        preco: insumosTable.precoUnitario,
        unidade: insumosTable.unidade,
        categoria: insumosTable.categoria,
      }).from(insumosTable)
        .where(eq(insumosTable.tenantId, tenantId));
      const ordens = await tx.select({
        id: abOrdensCompraTable.id,
        status: abOrdensCompraTable.status,
      }).from(abOrdensCompraTable)
        .where(and(
          eq(abOrdensCompraTable.tenantId, tenantId),
          inArray(abOrdensCompraTable.status, ["sugerida", "aprovada", "pendente_entrega", "parcialmente_recebida"]),
        ));
      const sugeridas = ordens.filter(o => o.status === "sugerida").map(o => o.id);
      const itensSugeridos = sugeridas.length ? await tx.select({
        insumoId: abOrdemCompraItensTable.insumoId,
        quantidade: abOrdemCompraItensTable.quantidade,
        custoEstimado: abOrdemCompraItensTable.custoEstimado,
        unidade: abOrdemCompraItensTable.unidade,
      }).from(abOrdemCompraItensTable).where(and(
        eq(abOrdemCompraItensTable.tenantId, tenantId), inArray(abOrdemCompraItensTable.ordemId, sugeridas),
      )) : [];
      const producaoHoje = await tx.select({
        status: abProducaoOrdensTable.status,
      }).from(abProducaoOrdensTable)
        .where(and(eq(abProducaoOrdensTable.tenantId, tenantId), eq(abProducaoOrdensTable.data, hoje)));
      // O painel só precisa dos IDs, mesmo em bases sem matriz_serie_id.
      const menusHoje = await tx.select({
        id: abCardapiosTable.id,
      }).from(abCardapiosTable)
        .where(and(eq(abCardapiosTable.tenantId, tenantId), eq(abCardapiosTable.data, hoje), eq(abCardapiosTable.ativo, true)));
      const menuIds = menusHoje.map((item) => item.id);
      const itensMenuHoje = menuIds.length
        ? await tx.select({ fichaId: abCardapioItensTable.fichaId }).from(abCardapioItensTable).where(and(eq(abCardapioItensTable.tenantId, tenantId), inArray(abCardapioItensTable.cardapioId, menuIds)))
        : [];
      const fichas = await tx.select({
        id: abFichasTecnicasTable.id,
        status: abFichasTecnicasTable.status,
      }).from(abFichasTecnicasTable).where(eq(abFichasTecnicasTable.tenantId, tenantId));
      const sobras14 = await tx.select({
        data: abSobrasTable.data,
        pesoKg: abSobrasTable.pesoKg,
        custoUnitario: abSobrasTable.custoUnitario,
        insumoId: abSobrasTable.insumoId,
      }).from(abSobrasTable)
        .where(and(eq(abSobrasTable.tenantId, tenantId), gte(abSobrasTable.data, diasAtras(hoje, 13))));
      const avaliacoesMes = await tx.select().from(abEstoqueAvaliacoesTable)
        .where(and(
          eq(abEstoqueAvaliacoesTable.tenantId, tenantId),
          sql`${abEstoqueAvaliacoesTable.locationId} IS NULL`,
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
      const recebimentosMes = await tx.select({
        insumoId: abRecebimentosTable.insumoId,
        quantidade: abRecebimentosTable.quantidade,
        unidade: abRecebimentosTable.unidade,
      }).from(abRecebimentosTable)
        .where(and(
          eq(abRecebimentosTable.tenantId, tenantId),
          eq(abRecebimentosTable.status, "aprovado"),
          sql`${abRecebimentosTable.createdAt} >= ${inicioMes}::date::timestamp AT TIME ZONE 'America/Sao_Paulo'`,
          sql`${abRecebimentosTable.createdAt} < (${hoje}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'`,
        ));
      const ocupacoesMes = await tx.select().from(abOcupacaoDiariaTable)
        .where(and(
          eq(abOcupacaoDiariaTable.tenantId, tenantId),
          gte(abOcupacaoDiariaTable.data, inicioMes),
          lte(abOcupacaoDiariaTable.data, hoje),
        ));
      const receitaTabela = await tx.select().from(abReceitaAtribuicaoTable)
        .where(and(
          eq(abReceitaAtribuicaoTable.tenantId, tenantId),
          eq(abReceitaAtribuicaoTable.ativo, true),
          lte(abReceitaAtribuicaoTable.vigenciaInicio, hoje),
        ))
        .orderBy(asc(abReceitaAtribuicaoTable.vigenciaInicio));
      const despesasMes = await tx.select().from(abDespesasRestauranteTable)
        .where(and(
          eq(abDespesasRestauranteTable.tenantId, tenantId),
          gte(abDespesasRestauranteTable.data, inicioMes),
          lte(abDespesasRestauranteTable.data, hoje),
        ));
      const extrasMes = await tx.select().from(abExtrasConvocacoesTable)
        .where(and(
          eq(abExtrasConvocacoesTable.tenantId, tenantId),
          gte(abExtrasConvocacoesTable.data, inicioMes),
          lte(abExtrasConvocacoesTable.data, hoje),
        ));
      const equipamentos = await tx.select().from(abEquipamentosTable)
        .where(and(eq(abEquipamentosTable.tenantId, tenantId), eq(abEquipamentosTable.ativo, true)));
      return {
        aj, config, ocupacaoHoje, ocupacaoOntem, previsoesHoje, ocupacoes14, previsoes14: [...previsoes14.filter(x => x.data !== hoje), ...previsoesHoje], saldos, insumos,
        ordens, itensSugeridos, producaoHoje, menusHoje, itensMenuHoje, fichas, sobras14, avaliacoesMes, recebimentosMes,
        ocupacoesMes, receitaTabela, despesasMes, extrasMes, equipamentos,
        refeicoesMes: Number(previsoesMes[0]?.total ?? 0) + ajusteHoje,
      };
    });

    const precoPorInsumo = new Map(dados.insumos.map((item) => [item.id, item.preco === null ? null : Number(item.preco)]));

    // ── Ocupação e demanda de hoje ───────────────────────────────────────
    const unidades = new Map(dados.insumos.map(i => [i.id, i.unidade]));
    function valorNaUnidade(id: string | null, qtd: number, medida: string | null) {
      const preco = id ? precoPorInsumo.get(id) : null;
      const convertido = id ? quantidadeNaUnidadeDoInsumo(qtd, medida, unidades.get(id)) : null;
      return preco == null || convertido == null ? null : preco * convertido;
    }
    const ocupacao = dados.ocupacaoHoje
      ? {
          adultos: dados.ocupacaoHoje.adultos ?? dados.ocupacaoHoje.previsaoAdultos,
          criancas: dados.ocupacaoHoje.criancas ?? dados.ocupacaoHoje.previsaoCriancas,
          uh: dados.ocupacaoHoje.uh ?? dados.ocupacaoHoje.previsaoUh,
          chegadas: dados.ocupacaoHoje.chegadas,
          saidas: dados.ocupacaoHoje.saidas,
          funcionarios: dados.ocupacaoHoje.funcionarios,
          eventos: dados.ocupacaoHoje.eventos,
          hospedes: (dados.ocupacaoHoje.adultos ?? 0) + (dados.ocupacaoHoje.criancas ?? 0),
        }
      : null;

    const demandaPorServico = SERVICOS_ALIMENTACAO.map((servico) => {
      const previsao = dados.previsoesHoje.find((item) => item.servico === servico);
      const mesmoDia = dados.aj && doHotel(servico);
      const ocupacaoServico = !mesmoDia && servicoUsaDiaAnterior(servico) ? dados.ocupacaoOntem : dados.ocupacaoHoje;
      const base = entradaDemandaDoServico(ocupacaoServico, servico, dados.config, hoje);
      if (!base) {
        return {
          servico,
          fonte: "sem_ocupacao" as const,
          pessoasReais: null,
          adultosEquivalentes: previsao?.adultosEquivalentes == null ? null : Number(previsao.adultosEquivalentes),
          atendimentosPrevistos: previsao?.ocupacao ?? null,
          confirmado: Boolean(previsao),
        };
      }
      const demanda = calcularDemandaServico(base, {
        servico,
        adesao: mesmoDia ? 1 : percentualParaFracao(numeroParametro(dados.config, "demanda.adesao", servico)) ?? 1,
        equivalenciaInfantil: percentualParaFracao(numeroParametro(dados.config, "demanda.equivalencia_infantil", servico)),
        equivalenciaInfantil06: percentualParaFracao(numeroParametro(dados.config, "demanda.equivalencia_infantil_0_6", servico)),
        equivalenciaInfantil712: percentualParaFracao(numeroParametro(dados.config, "demanda.equivalencia_infantil_7_12", servico)),
        margemSeguranca: mesmoDia ? 0 : percentualParaFracao(numeroParametro(dados.config, "demanda.margem_seguranca", servico)),
      });
      const sugestaoEq = demanda.pessoasPrevistas === null ? null : composicaoPrevista(base, demanda, Math.ceil(demanda.pessoasPrevistas)).equivalentes;
      return {
        servico,
        fonte: previsao ? "confirmada" as const : demanda.adesao === null ? "parametro_pendente" as const : "calculada" as const,
        pessoasReais: demanda.pessoas,
        adultosEquivalentes: previsao ? (previsao.adultosEquivalentes == null ? null : Number(previsao.adultosEquivalentes)) : sugestaoEq == null ? null : Number(sugestaoEq),
        atendimentosPrevistos: previsao?.ocupacao ?? (demanda.pessoasPrevistas === null ? null : Math.ceil(demanda.pessoasPrevistas)),
        confirmado: Boolean(previsao),
      };
    });

    // ── Estoque e compras ───────────────────────────────────────────────
    let valorEstoque = 0;
    let insumosSemPreco = 0;
    for (const saldo of dados.saldos) {
      const preco = precoPorInsumo.get(saldo.insumoId);
      if (preco === null || preco === undefined) { insumosSemPreco += 1; continue; }
      valorEstoque += Number(saldo.quantidade) * preco;
    }

    const compras = {
      abertas: dados.ordens.filter((item) => item.status === "sugerida").length,
      aprovadas: dados.ordens.filter((item) => ["aprovada", "pendente_entrega", "parcialmente_recebida"].includes(item.status)).length,
      aguardandoEntrega: dados.ordens.filter((item) => ["pendente_entrega", "parcialmente_recebida"].includes(item.status)).length,
      recebimentosMes: dados.recebimentosMes.length,
      valorEstimadoMes: Math.round(dados.recebimentosMes.reduce((soma, item) => {
        const preco = valorNaUnidade(item.insumoId, 1, item.unidade);
        return preco === null || preco === undefined ? soma : soma + Number(item.quantidade) * preco;
      }, 0) * 100) / 100,
    };

    // ── CMV ─────────────────────────────────────────────────────────────
    const avaliacoes = [...dados.avaliacoesMes].sort((a, b) => a.data.localeCompare(b.data));
    const inicial = avaliacoes[0] ?? null;
    const final = avaliacoes[avaliacoes.length - 1] ?? null;
    const comprasMes = dados.recebimentosMes.reduce((soma, item) => {
      const preco = valorNaUnidade(item.insumoId, 1, item.unidade);
      return preco === null || preco === undefined ? soma : soma + Number(item.quantidade) * preco;
    }, 0);
    const completo = dados.recebimentosMes.every(i => valorNaUnidade(i.insumoId, 1, i.unidade) !== null);
    const cmvMes = completo && inicial?.data === inicioMes && final?.data === hoje ? Number(inicial.valorTotal) + comprasMes - Number(final.valorTotal) : null;
    const meta = numeroParametro(dados.config, "cmv.meta_percentual");
    const custoPorRefeicao = cmvMes !== null && dados.refeicoesMes > 0
      ? Math.round((cmvMes / dados.refeicoesMes) * 100) / 100
      : null;

    // ── Receita atribuída, despesas e resultado ──────────────────────────
    // A receita NÃO é a diária inteira: é a parcela de alimentação cadastrada
    // por pensionamento. Sem tabela vigente única, fica "não apurado".
    const pessoasDiaMes = dados.ocupacoesMes.reduce(
      (soma, item) => soma + Number(item.adultos ?? 0) + Number(item.criancas ?? 0),
      0,
    );
    const candidatosReceita = dados.receitaTabela.filter(
      (item) => !item.vigenciaFim || item.vigenciaFim >= inicioMes,
    );
    const pensionamentosVigentes = [...new Set(candidatosReceita.map((item) => item.pensionamento))];
    let receitaMes: number | null = null;
    let motivoReceita: string | null = null;
    if (pensionamentosVigentes.length === 0) {
      motivoReceita = "Nenhum valor de alimentação por pensionamento cadastrado para o mês.";
    } else if (pensionamentosVigentes.length > 1) {
      motivoReceita = `Mais de um pensionamento vigente (${pensionamentosVigentes.join(", ")}). A apuração por pensionamento está em CMV.`;
    } else {
      const pensionamento = pensionamentosVigentes[0]!;
      const vigente = candidatosReceita.filter((item) => item.pensionamento === pensionamento).at(-1)!;
      receitaMes = calcularReceitaAtribuida({
        pessoasPorPensionamento: [{ pensionamento, pessoasDia: pessoasDiaMes }],
        valores: [{ pensionamento, valorPorPessoaDia: Number(vigente.valorPessoaDia) }],
      }).receita;
    }

    const despesasMesTotal = Math.round(
      dados.despesasMes.filter(x => !["alimentos", "bebidas"].includes(x.categoria)).reduce((soma, item) => soma + Number(item.valor), 0) * 100,
    ) / 100;
    const extrasMesTotal = Math.round(
      dados.extrasMes.reduce((soma, item) => soma + Number(item.valor), 0) * 100,
    ) / 100;

    const resultadoOperacional = receitaMes !== null && cmvMes !== null
      ? Math.round((receitaMes - cmvMes - despesasMesTotal - extrasMesTotal) * 100) / 100
      : null;
    const margemOperacional = resultadoOperacional !== null && receitaMes !== null && receitaMes > 0
      ? Math.round((resultadoOperacional / receitaMes) * 10000) / 100
      : null;

    const custoPorColaborador = cmvMes !== null && (ocupacao?.funcionarios ?? 0) > 0
      ? Math.round((cmvMes / Number(ocupacao!.funcionarios)) * 100) / 100
      : null;

    const comprasPrevistasValor = Math.round(
      dados.itensSugeridos
        .reduce((soma, item) => {
          const preco = Number(item.custoEstimado) > 0 ? Number(item.custoEstimado) : valorNaUnidade(item.insumoId, 1, item.unidade);
          return preco === null || preco === undefined ? soma : soma + Number(item.quantidade) * preco;
        }, 0) * 100,
    ) / 100;

    const categoriaPorInsumo = new Map(
      dados.insumos.map((item) => [item.id, item.categoria ?? "Sem categoria"]),
    );
    const comprasPorCategoria = new Map<string, number>();
    for (const recebimento of dados.recebimentosMes) {
      const preco = valorNaUnidade(recebimento.insumoId, 1, recebimento.unidade);
      if (preco === null || preco === undefined) continue;
      const categoria = categoriaPorInsumo.get(recebimento.insumoId!) ?? "Sem categoria";
      comprasPorCategoria.set(categoria, (comprasPorCategoria.get(categoria) ?? 0) + Number(recebimento.quantidade) * preco);
    }

    const desperdicioCusto = Math.round(
      dados.sobras14.reduce((soma, item) => {
        const unitario = item.custoUnitario !== null && item.custoUnitario !== undefined
          ? Number(item.custoUnitario)
          : item.insumoId
            ? valorNaUnidade(item.insumoId, 1, "kg")
            : null;
        return unitario === null ? soma : soma + Number(item.pesoKg) * unitario;
      }, 0) * 100,
    ) / 100;

    const extrasHoje = dados.extrasMes.filter((item) => item.data === hoje);
    const capacidade = {
      equipamentosAtivos: dados.equipamentos.length,
      comCapacidadePorCiclo: dados.equipamentos.filter((item) => item.capacidadePorCiclo !== null).length,
      tipos: [...new Set(dados.equipamentos.map((item) => item.tipo))],
      utilizacao: null as number | null,
      motivoUtilizacao: dados.equipamentos.length === 0
        ? "Nenhum equipamento cadastrado para calcular capacidade."
        : "A utilização por serviço depende da janela de produção e dos programas por equipamento.",
    };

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
    // Necessidade de equipe: usa produtividade POR FUNÇÃO e a refeição de maior
    // volume do dia. Se não há produtividade cadastrada, devolve motivo em vez
    // de um número inventado. Extras são sugestão com custo, nunca convocação.
    const equipe = await withTenantTx(tenantId, async (tx) => {
      const escalados = (await tx.execute(sql`
        SELECT COALESCE(c.nome, 'Sem função') AS funcao, count(*)::int AS total
          FROM ab_equipe e
          LEFT JOIN ab_cargos c ON c.tenant_id = e.tenant_id AND c.id = e.cargo_id
         WHERE e.tenant_id = ${tenantId} AND e.ativo = true
           AND e.dias_semana::jsonb @> to_jsonb(${new Date(`${hoje}T12:00:00Z`).getUTCDay()}::int)
         GROUP BY 1
      `) as unknown as { rows?: Array<{ funcao: string; total: number }> }).rows ?? [];
      const totalEscalados = escalados.reduce((soma, item) => soma + item.total, 0);
      const produtividade = await tx.select().from(abProdutividadeFuncaoTable)
        .where(eq(abProdutividadeFuncaoTable.tenantId, tenantId));

      const referencia = [...demandaPorServico]
        .filter((item) => (item.atendimentosPrevistos ?? 0) > 0)
        .sort((a, b) => (b.atendimentosPrevistos ?? 0) - (a.atendimentosPrevistos ?? 0))[0] ?? null;

      if (produtividade.length === 0 || !referencia?.atendimentosPrevistos) {
        return {
          escaladosHoje: totalEscalados,
          necessidade: null as number | null,
          deficit: null as number | null,
          extrasNecessarios: null as number | null,
          custoPrevistoExtras: null as number | null,
          baseServico: null as string | null,
          motivo: produtividade.length === 0
            ? "Necessidade de equipe: configure a produtividade por função."
            : "Necessidade de equipe: sem demanda prevista para o dia.",
        };
      }

      const dimensionamento = dimensionarEquipe({
        refeicoes: referencia.atendimentosPrevistos,
        funcoes: produtividade.map((funcao) => {
          const doFuncao = escalados.find((item) => item.funcao.toLowerCase() === funcao.funcao.toLowerCase());
          return {
            funcao: funcao.funcao,
            refeicoesPorHora: Number(funcao.refeicoesPorHora),
            horasDisponiveis: Number(funcao.horasTurno),
            profissionaisDisponiveis: doFuncao?.total ?? 0,
            custoHora: funcao.custoHora === null ? null : Number(funcao.custoHora),
          };
        }),
      });

      return {
        escaladosHoje: totalEscalados,
        necessidade: dimensionamento.profissionaisNecessarios,
        deficit: dimensionamento.deficitTotal,
        extrasNecessarios: dimensionamento.deficitTotal,
        custoPrevistoExtras: dimensionamento.custoPrevisto,
        baseServico: referencia.servico,
        motivo: dimensionamento.pendencias.length > 0 ? dimensionamento.pendencias.join(" ") : null,
      };
    });

    return res.json({
      data: hoje,
      ocupacao,
      demandaPorServico,
      estoque: {
        valor: Math.round(valorEstoque * 100) / 100,
        insumosComSaldo: new Set(dados.saldos.map(s => s.insumoId)).size,
        insumosSemPreco,
        fonte: "ab_estoque_saldos × preço do insumo",
      },
      compras: {
        ...compras,
        previstasValor: comprasPrevistasValor,
      },
      cmv: {
        valorMes: cmvMes === null ? null : Math.round(cmvMes * 100) / 100,
        meta,
        percentual: null,
        motivoPercentual: "Depende de receita atribuível configurada por pensionamento.",
        custoPorRefeicao,
        custoPorHospedeDia: custoPorHospedeDia(cmvMes, pessoasDiaMes),
        custoPorColaborador,
        serie: serieCmv,
      },
      financeiro: {
        receitaAtribuida: receitaMes,
        motivoReceita,
        pessoasDia: pessoasDiaMes,
        despesas: despesasMesTotal,
        extras: extrasMesTotal,
        resultadoOperacional,
        margemOperacional,
        metodo: "receita = pessoas-dia × parcela de alimentação do pensionamento; resultado = receita − CMV − despesas − extras",
        fonte: "ab_receita_atribuicao, ab_despesas_restaurante, ab_extras_convocacoes, ab_estoque_avaliacoes e ab_recebimentos",
      },
      capacidade,
      producao,
      desperdicio: {
        kg14: Math.round(desperdicio14 * 1000) / 1000,
        custo14: desperdicioCusto,
        serie: serieDesperdicio,
      },
      equipe,
      series: {
        ocupacao: serieOcupacao,
        demanda: serieDemanda,
        comprasCategoria: [...comprasPorCategoria.entries()]
          .map(([categoria, valor]) => ({ categoria, valor: Math.round(valor * 100) / 100 }))
          .sort((a, b) => b.valor - a.valor),
      },
      extrasHoje: {
        previstas: extrasHoje.length,
        custo: Math.round(extrasHoje.reduce((soma, item) => soma + Number(item.valor), 0) * 100) / 100,
      },
      indicadoresIndisponiveis: [
        ...(avaliacoes.length === 0 ? ["CMV do mês: sem avaliação de estoque registrada."] : []),
        "CMV %: requer receita atribuível por pensionamento.",
        ...(equipe.necessidade === null && equipe.motivo ? [equipe.motivo] : []),
        ...(receitaMes === null && motivoReceita ? [`Receita atribuída: ${motivoReceita}`] : []),
        ...(capacidade.utilizacao === null && capacidade.motivoUtilizacao ? [`Capacidade produtiva: ${capacidade.motivoUtilizacao}`] : []),
      ],
    });
  } catch (error) {
    console.error("[ab-dashboard]", error);
    return res.status(500).json({ error: "Não foi possível montar o dashboard" });
  }
});

router.get("/tenants/:tenantId/ab/recomendacoes", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const recomendacoes = await getRestaurantRecommendations(tenantId);
    return res.json(recomendacoes);
  } catch (error) {
    console.error("[ab-dashboard] recomendacoes", error);
    return res.status(500).json({ error: "Não foi possível gerar as recomendações" });
  }
});


const resolverCardapioSchema = z.object({
  cardapioId: z.string().uuid(),
  itemId: z.string().uuid(),
  acao: z.enum(["vincular", "remover"]),
  fichaId: z.string().uuid().optional(),
});

router.get("/tenants/:tenantId/ab/recomendacoes/cardapio", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const data = String(req.query.data ?? "");
  const servico = String(req.query.servico ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !servico) return res.status(422).json({ error: "Informe data e serviço" });
  try {
    const dados = await withTenantTx(tenantId, async (tx) => {
      const menus = await tx.select().from(abCardapiosTable).where(and(
        eq(abCardapiosTable.tenantId, tenantId),
        eq(abCardapiosTable.data, data),
        eq(abCardapiosTable.servico, servico),
      ));
      const menuIds = menus.map((menu) => menu.id);
      const itens = menuIds.length
        ? await tx.select().from(abCardapioItensTable).where(and(
            eq(abCardapioItensTable.tenantId, tenantId),
            inArray(abCardapioItensTable.cardapioId, menuIds),
          ))
        : [];
      const fichas = await tx.select({
        id: abFichasTecnicasTable.id,
        nome: abFichasTecnicasTable.nome,
        status: abFichasTecnicasTable.status,
        rendimentoPorcoes: abFichasTecnicasTable.rendimentoPorcoes,
      }).from(abFichasTecnicasTable).where(eq(abFichasTecnicasTable.tenantId, tenantId));
      const porId = new Map(fichas.map((ficha) => [ficha.id, ficha]));
      const validas = fichas
        .filter((ficha) => ficha.status !== "pendente" && ficha.status !== "rascunho" && Number(ficha.rendimentoPorcoes) > 0)
        .map((ficha) => ({ id: ficha.id, nome: ficha.nome }));
      const cardapios = menus.map((menu) => ({
        id: menu.id,
        data: menu.data,
        servico: menu.servico,
        itens: itens.filter((item) => item.cardapioId === menu.id).flatMap((item) => {
          const ficha = porId.get(item.fichaId);
          const invalida = !ficha || ficha.status === "pendente" || ficha.status === "rascunho" || Number(ficha.rendimentoPorcoes) <= 0;
          return invalida
            ? [{ id: item.id, fichaId: item.fichaId, fichaNome: item.fichaNome, motivo: !ficha ? "Ficha não encontrada" : "Ficha pendente/rascunho ou sem rendimento" }]
            : [];
        }),
      }));
      return { cardapios, fichas: validas };
    });
    return res.json(dados);
  } catch (error) {
    console.error("[ab-dashboard] recomendacoes/cardapio", error);
    return res.status(500).json({ error: "Não foi possível carregar o cardápio" });
  }
});

router.post("/tenants/:tenantId/ab/recomendacoes/cardapio/resolver", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const parsed = resolverCardapioSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Dados inválidos", fields: parsed.error.issues.map((issue) => issue.path.join(".")) });
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [item] = await tx.select().from(abCardapioItensTable).where(and(
        eq(abCardapioItensTable.tenantId, tenantId),
        eq(abCardapioItensTable.id, parsed.data.itemId),
        eq(abCardapioItensTable.cardapioId, parsed.data.cardapioId),
      ));
      if (!item) throw new Error("Item não encontrado neste cardápio");
      if (parsed.data.acao === "remover") {
        await tx.delete(abCardapioItensTable).where(and(
          eq(abCardapioItensTable.tenantId, tenantId),
          eq(abCardapioItensTable.id, parsed.data.itemId),
        ));
        return { ok: true, acao: "removido" as const };
      }
      if (!parsed.data.fichaId) throw new Error("Escolha a ficha técnica");
      const [ficha] = await tx.select().from(abFichasTecnicasTable).where(and(
        eq(abFichasTecnicasTable.tenantId, tenantId),
        eq(abFichasTecnicasTable.id, parsed.data.fichaId),
      ));
      if (!ficha || ficha.status === "pendente" || ficha.status === "rascunho" || Number(ficha.rendimentoPorcoes) <= 0) {
        throw new Error("Ficha inválida para vincular");
      }
      await tx.update(abCardapioItensTable).set({
        fichaId: ficha.id,
        fichaNome: ficha.nome,
        updatedAt: new Date(),
      }).where(and(
        eq(abCardapioItensTable.tenantId, tenantId),
        eq(abCardapioItensTable.id, parsed.data.itemId),
      ));
      return { ok: true, acao: "vinculado" as const };
    });
    return res.json(resultado);
  } catch (error) {
    console.error("[ab-dashboard] recomendacoes/cardapio/resolver", error);
    return res.status(422).json({ error: error instanceof Error ? error.message : "Não foi possível resolver" });
  }
});


const CALENDARIO_SERVICOS = ["cafe_manha", "lanche_manha", "almoco", "lanche_tarde", "jantar", "refeitorio", "refeitorio_noite", "evento", "outro"] as const;

router.get("/tenants/:tenantId/ab/calendario", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const inicio = String(req.query.inicio ?? new Date().toISOString().slice(0, 10));
  const dias = Math.min(Math.max(Number(req.query.dias ?? 7) || 7, 1), 31);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio)) return res.status(422).json({ error: "Data inicial inválida" });
  const start = new Date(`${inicio}T12:00:00Z`);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + dias - 1);
  const fim = end.toISOString().slice(0, 10);
  try {
    const dados = await withTenantTx(tenantId, async (tx) => {
      const menus = await tx.select({
        data: abCardapiosTable.data,
        servico: abCardapiosTable.servico,
        nome: abCardapiosTable.nome,
        id: abCardapiosTable.id,
        agenda: documentoAgenda.as("agenda_dia"),
      }).from(abCardapiosTable).where(and(
        eq(abCardapiosTable.tenantId, tenantId),
        eq(abCardapiosTable.ativo, true),
        gte(abCardapiosTable.data, inicio),
        lte(abCardapiosTable.data, fim),
      ));
      const salvas = await tx.select({
        data: abBriffingPrevisoesTable.data,
        servico: abBriffingPrevisoesTable.servico,
        ocupacao: abBriffingPrevisoesTable.ocupacao,
        adultosEquivalentes: abBriffingPrevisoesTable.adultosEquivalentes,
      }).from(abBriffingPrevisoesTable).where(and(
        eq(abBriffingPrevisoesTable.tenantId, tenantId),
        gte(abBriffingPrevisoesTable.data, inicio),
        lte(abBriffingPrevisoesTable.data, fim),
      ));
      const previsoes = await alinharPrevisoes(tx, tenantId, salvas);
      // Sem ocupação não existe previsão nem compra. O calendário precisa
      // saber disso para dizer o motivo da célula vazia, em vez de "sem dado".
      const ocupacoes = await tx.select({
        data: abOcupacaoDiariaTable.data,
        adultos: abOcupacaoDiariaTable.adultos,
        criancas: abOcupacaoDiariaTable.criancas,
      }).from(abOcupacaoDiariaTable).where(and(
        eq(abOcupacaoDiariaTable.tenantId, tenantId),
        gte(abOcupacaoDiariaTable.data, inicio),
        lte(abOcupacaoDiariaTable.data, fim),
      ));
      const days = [];
      for (let offset = 0; offset < dias; offset += 1) {
        const date = new Date(start);
        date.setUTCDate(date.getUTCDate() + offset);
        const data = date.toISOString().slice(0, 10);
        const servicos: Record<string, unknown> = {};
        for (const servico of CALENDARIO_SERVICOS) {
          const noDia = menus.filter(item => item.data === data && item.servico === servico);
          const eventos = noDia.flatMap(item => item.agenda ? [{
            cardapioId: item.id, nome: item.agenda.evento, hora: item.agenda.hora,
            menu: item.nome, base: item.agenda.base,
          }] : []).sort((a,b) => a.hora.localeCompare(b.hora) || a.nome.localeCompare(b.nome));
          const base = eventos.reduce((s,e) => s + e.base, 0);
          const previsao = previsoes.find((item) => item.data === data && item.servico === servico);
          servicos[servico] = {
            menu: noDia.map(m => m.nome).join(" · ") || null,
            eventos,
            pessoas: eventos.length ? null : previsao?.ocupacao ?? null,
            equivalentes: eventos.length ? base : previsao?.adultosEquivalentes ?? null,
          };
        }
        const ocupacao = ocupacoes.find((item) => item.data === data);
        days.push({
          data,
          servicos,
          ocupacao: ocupacao
            ? { adultos: ocupacao.adultos, criancas: ocupacao.criancas }
            : null,
        });
      }
      return { inicio, dias, days };
    });
    return res.json(dados);
  } catch (error) {
    console.error("[ab-dashboard] calendario", error);
    return res.status(500).json({ error: "Não foi possível carregar o calendário" });
  }
});

export default router;
