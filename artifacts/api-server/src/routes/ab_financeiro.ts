import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { alinharPrevisoes } from "../lib/ab/ocupacao-aj.js";
import { Router, type IRouter } from "express";
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abBriffingPrevisoesTable,
  abCardapioItensTable,
  abCardapioMatrizItensTable,
  abCardapioMatrizesTable,
  abCardapiosTable,
  abDespesasRestauranteTable,
  abEstoqueAvaliacoesTable,
  abEstoqueInsumosTable,
  abFichaInsumosTable,
  abFichasTecnicasTable,
  abInventarioItensTable,
  abInventariosTable,
  abOcupacaoDiariaTable,
  abRecebimentosTable,
  abReceitaAtribuicaoTable,
  abSobrasTable,
  insumosTable,
} from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import {
  custoPorHospedeDia,
  calcularCmvProjetado,
  calcularCmvReal,
  calcularReceitaAtribuida,
  calcularResultado,
  indicadoresDesperdicio,
  type CustoOperacional,
} from "../lib/ab/cmv.js";
import { custoDoComprado, quantidadeComprada, quantidadeNaUnidadeDoInsumo } from "../lib/ab/comprado-custo.js";
import { diaSemanaISO } from "../lib/ab/quantitativo-cardapio.js";

const router: IRouter = Router();

const dataISO = z.iso.date();
const CATEGORIAS = [
  "alimentos", "bebidas", "mao_de_obra_fixa", "extras", "energia", "gas",
  "agua", "limpeza", "manutencao", "outros",
] as const;

/**
 * Central financeira do restaurante.
 *
 * CMV real = estoque inicial + compras líquidas − estoque final + ajustes.
 *
 * Origens:
 *  - estoque inicial/final: `ab_estoque_avaliacoes` (snapshot datado). Sem
 *    snapshot, o valor atual é usado como ESTIMATIVA e o campo `estimado` fica
 *    true — a tela mostra a ressalva; nunca finge número fechado.
 *  - compras: `ab_recebimentos` aprovados no período, valorizados pelo preço do
 *    insumo. Recebimento sem preço entra em `semCusto`, não em zero.
 *  - ajustes: divergências de inventários aprovados no período.
 *  - receita: parcela da diária por pensionamento (`ab_receita_atribuicao`).
 *    Sem valor configurado, CMV% = "Não apurado".
 *  - despesas operacionais: `ab_despesas_restaurante`, fora do CMV.
 *
 * Transferência entre posições não entra aqui: ela não é compra nem consumo.
 */

function hojeISO(): string {
  const agora = new Date();
  return new Date(agora.getTime() - agora.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function diasEntre(inicio: string, fim: string): string[] {
  const dias: string[] = [];
  const cursor = new Date(`${inicio}T12:00:00Z`);
  const limite = new Date(`${fim}T12:00:00Z`);
  while (cursor <= limite && dias.length <= 400) {
    dias.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dias;
}

function arredondar(valor: number, casas = 2): number {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
}

type Precos = { porInsumo: Map<string, number>; unidadePorInsumo: Map<string, string> };

async function carregarPrecos(tx: Parameters<Parameters<typeof withTenantTx>[1]>[0], tenantId: string): Promise<Precos> {
  const insumos = await tx
    .select({ id: insumosTable.id, preco: insumosTable.precoUnitario, unidade: insumosTable.unidade })
    .from(insumosTable)
    .where(eq(insumosTable.tenantId, tenantId));
  const porInsumo = new Map<string, number>();
  const unidadePorInsumo = new Map<string, string>();
  for (const insumo of insumos) {
    unidadePorInsumo.set(insumo.id, (insumo.unidade ?? "").toLowerCase());
    if (insumo.preco !== null && insumo.preco !== undefined) {
      const preco = Number(insumo.preco);
      if (Number.isFinite(preco) && preco >= 0) porInsumo.set(insumo.id, preco);
    }
  }
  return { porInsumo, unidadePorInsumo };
}

async function valorEstoqueAtual(tx: Parameters<Parameters<typeof withTenantTx>[1]>[0], tenantId: string, precos: Precos) {
  const saldos = await tx
    .select({ insumoId: abEstoqueInsumosTable.insumoId, quantidade: abEstoqueInsumosTable.quantidade })
    .from(abEstoqueInsumosTable)
    .where(eq(abEstoqueInsumosTable.tenantId, tenantId));
  let valor = 0;
  let semPreco = 0;
  for (const saldo of saldos) {
    const preco = precos.porInsumo.get(saldo.insumoId);
    if (preco === undefined) { semPreco += 1; continue; }
    valor += Number(saldo.quantidade) * preco;
  }
  return { valor: arredondar(valor), semPreco };
}

/** Snapshot de avaliação mais recente até a data (inclusive). */
async function avaliacaoAte(
  tx: Parameters<Parameters<typeof withTenantTx>[1]>[0],
  tenantId: string,
  data: string,
): Promise<{ valor: number; data: string } | null> {
  const [linha] = await tx
    .select({ valor: abEstoqueAvaliacoesTable.valorTotal, data: abEstoqueAvaliacoesTable.data })
    .from(abEstoqueAvaliacoesTable)
    .where(and(eq(abEstoqueAvaliacoesTable.tenantId, tenantId), sql`${abEstoqueAvaliacoesTable.locationId} IS NULL`, lte(abEstoqueAvaliacoesTable.data, data)))
    .orderBy(sql`${abEstoqueAvaliacoesTable.data} DESC`)
    .limit(1);
  return linha ? { valor: Number(linha.valor), data: linha.data } : null;
}

async function comprasDoPeriodo(
  tx: Parameters<Parameters<typeof withTenantTx>[1]>[0],
  tenantId: string,
  inicio: string,
  fim: string,
  precos: Precos,
) {
  const recebimentos = await tx
    .select({
      id: abRecebimentosTable.id,
      insumoId: abRecebimentosTable.insumoId,
      quantidade: abRecebimentosTable.quantidade,
      unidade: abRecebimentosTable.unidade,
      status: abRecebimentosTable.status,
      data: sql<string>`to_char(${abRecebimentosTable.createdAt} AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD')`,
    })
    .from(abRecebimentosTable)
    .where(and(
      eq(abRecebimentosTable.tenantId, tenantId),
      eq(abRecebimentosTable.status, "aprovado"),
      sql`${abRecebimentosTable.createdAt} >= ${inicio}::date::timestamp AT TIME ZONE 'America/Sao_Paulo'`,
      sql`${abRecebimentosTable.createdAt} < (${fim}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'`,
    ));

  let valor = 0;
  let semCusto = 0;
  const porDia = new Map<string, number>();
  for (const item of recebimentos) {
    const preco = item.insumoId ? precos.porInsumo.get(item.insumoId) : undefined;
    if (preco === undefined) { semCusto += 1; continue; }
    const quantidade = quantidadeNaUnidadeDoInsumo(Number(item.quantidade), item.unidade, precos.unidadePorInsumo.get(item.insumoId!));
    if (quantidade === null) { semCusto += 1; continue; }
    const custo = quantidade * preco;
    valor += custo;
    porDia.set(item.data, arredondar((porDia.get(item.data) ?? 0) + custo));
  }
  return {
    valor: arredondar(valor),
    recebimentos: recebimentos.length,
    semCusto,
    porDia: [...porDia.entries()].map(([data, valor]) => ({ data, valor })).sort((a, b) => a.data.localeCompare(b.data)),
  };
}

async function ajustesDoPeriodo(
  tx: Parameters<Parameters<typeof withTenantTx>[1]>[0],
  tenantId: string,
  inicio: string,
  fim: string,
) {
  const linhas = await tx
    .select({
      divergencia: abInventarioItensTable.divergencia,
      custo: abInventarioItensTable.custoUnitario,
      data: abInventariosTable.data,
    })
    .from(abInventarioItensTable)
    .innerJoin(abInventariosTable, and(
      eq(abInventariosTable.tenantId, abInventarioItensTable.tenantId),
      eq(abInventariosTable.id, abInventarioItensTable.inventarioId),
    ))
    .where(and(
      eq(abInventarioItensTable.tenantId, tenantId),
      eq(abInventariosTable.status, "aprovado"),
      gte(abInventariosTable.data, inicio),
      lte(abInventariosTable.data, fim),
    ));
  let valor = 0;
  for (const linha of linhas) {
    if (linha.divergencia === null) continue;
    // Falta (divergência negativa) AUMENTA o CMV; sobra reduz.
    valor += -Number(linha.divergencia) * Number(linha.custo ?? 0);
  }
  return { valor: arredondar(valor), itens: linhas.length };
}

async function desperdicioDoPeriodo(
  tx: Parameters<Parameters<typeof withTenantTx>[1]>[0],
  tenantId: string,
  inicio: string,
  fim: string,
  precos: Precos,
) {
  const sobras = await tx
    .select({
      data: abSobrasTable.data,
      pesoKg: abSobrasTable.pesoKg,
      insumoId: abSobrasTable.insumoId,
      custoUnitario: abSobrasTable.custoUnitario,
      unidade: abSobrasTable.unidade,
      quantidade: abSobrasTable.quantidade,
    })
    .from(abSobrasTable)
    .where(and(
      eq(abSobrasTable.tenantId, tenantId),
      gte(abSobrasTable.data, inicio),
      lte(abSobrasTable.data, fim),
    ));
  let kg = 0;
  let custo = 0;
  let semCusto = 0;
  for (const sobra of sobras) {
    const peso = Number(sobra.pesoKg);
    kg += peso;
    let valor: number | null = null;
    if (sobra.custoUnitario !== null && sobra.custoUnitario !== undefined) {
      // custo_unitario é por kg quando a sobra está em kg.
      valor = sobra.unidade === "kg" || sobra.unidade === null ? peso * Number(sobra.custoUnitario) : Number(sobra.quantidade ?? 0) * Number(sobra.custoUnitario);
    } else if (sobra.insumoId) {
      const precoBase = precos.porInsumo.get(sobra.insumoId);
      const unidade = precos.unidadePorInsumo.get(sobra.insumoId);
      if (precoBase !== undefined && unidade === "g") valor = peso * 1000 * precoBase;
      else if (precoBase !== undefined && unidade === "ml") valor = peso * 1000 * precoBase;
    }
    if (valor === null) { semCusto += 1; continue; }
    custo += valor;
  }
  return { kg: arredondar(kg, 3), custo: arredondar(custo), semCusto };
}

async function receitaAtribuidaDoPeriodo(
  tx: Parameters<Parameters<typeof withTenantTx>[1]>[0],
  tenantId: string,
  inicio: string,
  fim: string,
  pensionamentoInformado: string | null,
) {
  const ocupacoes = await tx
    .select({
      data: abOcupacaoDiariaTable.data,
      adultos: abOcupacaoDiariaTable.adultos,
      criancas: abOcupacaoDiariaTable.criancas,
    })
    .from(abOcupacaoDiariaTable)
    .where(and(
      eq(abOcupacaoDiariaTable.tenantId, tenantId),
      gte(abOcupacaoDiariaTable.data, inicio),
      lte(abOcupacaoDiariaTable.data, fim),
    ));

  const tabela = await tx
    .select()
    .from(abReceitaAtribuicaoTable)
    .where(and(
      eq(abReceitaAtribuicaoTable.tenantId, tenantId),
      eq(abReceitaAtribuicaoTable.ativo, true),
      lte(abReceitaAtribuicaoTable.vigenciaInicio, fim),
    ))
    .orderBy(asc(abReceitaAtribuicaoTable.vigenciaInicio));

  const vigentes = tabela.filter((item) => !item.vigenciaFim || item.vigenciaFim >= inicio);
  const candidatos = pensionamentoInformado
    ? vigentes.filter((item) => item.pensionamento === pensionamentoInformado)
    : vigentes;
  const pensionamentos = [...new Set(candidatos.map((item) => item.pensionamento))];

  if (pensionamentos.length === 0) {
    return {
      receita: null as number | null,
      pendencias: ["Receita atribuível: nenhum valor de alimentação configurado para o período/pensionamento."],
      pessoasDia: 0,
      detalhe: [],
    };
  }
  if (pensionamentos.length > 1 && !pensionamentoInformado) {
    return {
      receita: null as number | null,
      pendencias: ["Receita atribuível: mais de um pensionamento com valor vigente. Informe ?pensionamento= para apurar."],
      pessoasDia: 0,
      detalhe: [],
    };
  }

  const pensionamento = pensionamentos[0]!;
  const pessoasDia = ocupacoes.reduce((soma, item) => soma + Number(item.adultos ?? 0) + Number(item.criancas ?? 0), 0);
  // Usa o valor vigente mais recente que cobre o período.
  const vigente = candidatos.filter((item) => item.pensionamento === pensionamento).at(-1)!;
  const apurado = calcularReceitaAtribuida({
    pessoasPorPensionamento: [{ pensionamento, pessoasDia }],
    valores: [{ pensionamento, valorPorPessoaDia: Number(vigente.valorPessoaDia) }],
  });
  return { receita: apurado.receita, pendencias: apurado.pendencias, pessoasDia, detalhe: apurado.porPensionamento };
}

// ─── CMV realizado ─────────────────────────────────────────────────────────

router.get("/tenants/:tenantId/ab/financeiro/cmv", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({
    dataInicio: dataISO.optional(),
    dataFim: dataISO.optional(),
    pensionamento: z.string().trim().max(80).optional(),
  }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Filtro inválido", fields: camposInvalidos(filtro.error) });

  const fim = filtro.data.dataFim ?? hojeISO();
  const inicio = filtro.data.dataInicio ?? `${fim.slice(0, 7)}-01`;
  if (fim < inicio) return res.status(422).json({ error: "Data final menor que a inicial" });

  try {
    const dados = await withTenantTx(tenantId, async (tx) => {
      const precos = await carregarPrecos(tx, tenantId);
      const [inicialSnapshot, finalSnapshot] = await Promise.all([
        avaliacaoAte(tx, tenantId, inicio),
        avaliacaoAte(tx, tenantId, fim),
      ]);
      const atual = await valorEstoqueAtual(tx, tenantId, precos);
      const compras = await comprasDoPeriodo(tx, tenantId, inicio, fim, precos);
      const ajustes = await ajustesDoPeriodo(tx, tenantId, inicio, fim);
      const desperdicio = await desperdicioDoPeriodo(tx, tenantId, inicio, fim, precos);
      const receita = await receitaAtribuidaDoPeriodo(tx, tenantId, inicio, fim, filtro.data.pensionamento ?? null);
      const despesas = await tx
        .select()
        .from(abDespesasRestauranteTable)
        .where(and(
          eq(abDespesasRestauranteTable.tenantId, tenantId),
          gte(abDespesasRestauranteTable.data, inicio),
          lte(abDespesasRestauranteTable.data, fim),
        ));
      return { inicialSnapshot, finalSnapshot, atual, compras, ajustes, desperdicio, receita, despesas };
    });

    const estimadoInicial = dados.inicialSnapshot?.data !== inicio;
    const estimadoFinal = dados.finalSnapshot?.data !== fim;
    const estoqueInicial = dados.inicialSnapshot?.valor ?? dados.atual.valor;
    const estoqueFinal = dados.finalSnapshot?.valor ?? dados.atual.valor;

    const cmv = calcularCmvReal({
      estoqueInicial,
      comprasLiquidas: dados.compras.valor,
      estoqueFinal,
      ajustes: dados.ajustes.valor,
      receita: dados.receita.receita,
    });

    const custos: CustoOperacional[] = dados.despesas.map((item) => ({
      categoria: item.categoria as CustoOperacional["categoria"],
      descricao: item.descricao ?? item.categoria,
      valor: Number(item.valor),
    }));
    const resultado = calcularResultado({ receita: dados.receita.receita, custos, cmvEstoque: cmv.cmv });

    const refeicoes = await withTenantTx(tenantId, async (tx) => {
      const salvas = await tx.select({
        data: abBriffingPrevisoesTable.data, servico: abBriffingPrevisoesTable.servico,
        ocupacao: abBriffingPrevisoesTable.ocupacao,
      }).from(abBriffingPrevisoesTable).where(and(
        eq(abBriffingPrevisoesTable.tenantId, tenantId),
        gte(abBriffingPrevisoesTable.data, inicio), lte(abBriffingPrevisoesTable.data, fim),
      ));
      const alinhadas = await alinharPrevisoes(tx, tenantId, salvas);
      return { total: alinhadas.reduce((total, linha) => total + Number(linha.ocupacao ?? 0), 0) };
    });

    const desperdicio = indicadoresDesperdicio({
      registros: [{ kg: dados.desperdicio.kg, custo: dados.desperdicio.custo }],
      refeicoesServidas: Number(refeicoes?.total ?? 0),
      hospedesDia: dados.receita.pessoasDia,
      cmv: cmv.cmv,
    });

    const pendencias = [
      ...cmv.pendencias,
      ...dados.receita.pendencias,
      ...resultado.pendencias,
    ];
    if (estimadoFinal) pendencias.push(dados.finalSnapshot
      ? "Estoque final estimado pela avaliação de " + dados.finalSnapshot.data + ". Falta avaliação em " + fim + "."
      : "Estoque final estimado pelo saldo atual (sem avaliação datada).");
    if (estimadoInicial) pendencias.push(dados.inicialSnapshot
      ? "Estoque inicial estimado pela avaliação de " + dados.inicialSnapshot.data + ". Falta avaliação em " + inicio + "."
      : "Estoque inicial estimado pelo saldo atual (sem avaliação datada).");
    if (dados.compras.semCusto > 0) pendencias.push(`${dados.compras.semCusto} recebimento(s) sem preço ou unidade compatível — fora do valor de compras.`);
    if (dados.atual.semPreco > 0) pendencias.push(`${dados.atual.semPreco} insumo(s) sem preço — fora da avaliação de estoque.`);
    if (dados.desperdicio.semCusto > 0) pendencias.push(`${dados.desperdicio.semCusto} sobra(s) sem custo — fora do custo de desperdício.`);

    return res.json({
      periodo: { inicio, fim },
      cmv,
      composicao: {
        estoqueInicial: { valor: estoqueInicial, estimado: estimadoInicial, data: dados.inicialSnapshot?.data ?? null },
        estoqueFinal: { valor: estoqueFinal, estimado: estimadoFinal, data: dados.finalSnapshot?.data ?? null },
        compras: dados.compras,
        ajustes: dados.ajustes,
        desperdicio,
      },
      receita: {
        valor: dados.receita.receita,
        pessoasDia: dados.receita.pessoasDia,
        detalhe: dados.receita.detalhe,
        metodo: "parcela da diária por pensionamento × pessoas-dia (não usa o valor cheio da diária)",
      },
      resultado,
      refeicoes: Number(refeicoes?.total ?? 0),
      custoPorRefeicao: Number(refeicoes?.total ?? 0) > 0 ? arredondar(cmv.cmv / Number(refeicoes!.total)) : null,
      custoPorHospedeDia: custoPorHospedeDia(cmv.cmv, dados.receita.pessoasDia),
      pendencias: [...new Set(pendencias)],
    });
  } catch (error) {
    console.error("[ab-financeiro] cmv", error);
    return res.status(500).json({ error: "Não foi possível apurar o CMV" });
  }
});

// ─── CMV projetado ─────────────────────────────────────────────────────────

router.get("/tenants/:tenantId/ab/financeiro/projetado", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({ dataInicio: dataISO, dataFim: dataISO.optional(), servico: z.string().regex(/^[a-z_]{1,40}$/).optional() }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Filtro inválido", fields: camposInvalidos(filtro.error) });
  const inicio = filtro.data.dataInicio;
  const fim = filtro.data.dataFim ?? inicio;
  if (fim < inicio) return res.status(422).json({ error: "Data final menor que a inicial" });

  try {
    const dados = await withTenantTx(tenantId, async (tx) => {
      const precos = await carregarPrecos(tx, tenantId);
      const menus = await tx
        .select()
        .from(abCardapiosTable)
        .where(and(
          eq(abCardapiosTable.tenantId, tenantId),
          eq(abCardapiosTable.ativo, true),
          gte(abCardapiosTable.data, inicio),
          lte(abCardapiosTable.data, fim),
          filtro.data.servico ? eq(abCardapiosTable.servico, filtro.data.servico) : undefined,
        ));
      const menuIds = menus.map((item) => item.id);
      const itens = menuIds.length
        ? await tx.select().from(abCardapioItensTable).where(and(
            eq(abCardapioItensTable.tenantId, tenantId),
            inArray(abCardapioItensTable.cardapioId, menuIds),
          ))
        : [];
      const fichaIds = [...new Set(itens.map((item) => item.fichaId))];
      const fichas = fichaIds.length
        ? await tx.select().from(abFichasTecnicasTable).where(and(
            eq(abFichasTecnicasTable.tenantId, tenantId),
            inArray(abFichasTecnicasTable.id, fichaIds),
          ))
        : [];
      const insumosFicha = fichaIds.length
        ? await tx.select().from(abFichaInsumosTable).where(and(
            eq(abFichaInsumosTable.tenantId, tenantId),
            inArray(abFichaInsumosTable.fichaId, fichaIds),
          ))
        : [];
      const salvas = await tx
        .select()
        .from(abBriffingPrevisoesTable)
        .where(and(
          eq(abBriffingPrevisoesTable.tenantId, tenantId),
          gte(abBriffingPrevisoesTable.data, inicio),
          lte(abBriffingPrevisoesTable.data, fim),
        ));
      const previsoes = await alinharPrevisoes(tx, tenantId, salvas);
      // Itens comprados de fornecedor: não estão no cardápio (não têm ficha),
      // mas pesam no CMV. A matriz confirmada de cada serviço é a fonte.
      const matrizes = await tx
        .select()
        .from(abCardapioMatrizesTable)
        .where(and(
          eq(abCardapioMatrizesTable.tenantId, tenantId),
          eq(abCardapioMatrizesTable.finalidadeConfirmada, true),
          eq(abCardapioMatrizesTable.status, "confirmada"),
        ))
        .orderBy(sql`${abCardapioMatrizesTable.createdAt} DESC`);
      const matrizIds = matrizes.map((matriz) => matriz.id);
      const comprados = matrizIds.length
        ? await tx
            .select()
            .from(abCardapioMatrizItensTable)
            .where(and(
              eq(abCardapioMatrizItensTable.tenantId, tenantId),
              inArray(abCardapioMatrizItensTable.matrizId, matrizIds),
              eq(abCardapioMatrizItensTable.comprado, true),
            ))
        : [];
      return { precos, menus, itens, fichas, insumosFicha, previsoes, matrizes, comprados };
    });

    const fichaPorId = new Map(dados.fichas.map((item) => [item.id, item]));
    const insumosPorFicha = new Map<string, typeof dados.insumosFicha>();
    for (const insumo of dados.insumosFicha) {
      const lista = insumosPorFicha.get(insumo.fichaId) ?? [];
      lista.push(insumo);
      insumosPorFicha.set(insumo.fichaId, lista);
    }
    const previsaoPorChave = new Map(dados.previsoes.map((item) => [`${item.data}|${item.servico}`, item]));

    const matrizPorServico = new Map<string, typeof dados.matrizes[number]>();
    for (const matriz of dados.matrizes) {
      if (!matrizPorServico.has(matriz.servico)) matrizPorServico.set(matriz.servico, matriz);
    }
    const compradosPorMatriz = new Map<string, typeof dados.comprados>();
    for (const item of dados.comprados) {
      const lista = compradosPorMatriz.get(item.matrizId) ?? [];
      lista.push(item);
      compradosPorMatriz.set(item.matrizId, lista);
    }
    const compradosPorDia = new Set<string>();

    const itensProjetados: Array<{
      cardapio: string; data: string; servico: string; prato: string; porcoes: number;
      custoPorPorcao: number; custoTotal: number;
      origem: "ficha" | "comprado";
      itemId: string;
      apuracao: "completa" | "parcial" | "pendente";
      /** Unidade da quantidade quando o item é comprado (unidade, kg…). */
      unidade?: string | null;
    }> = [];
    const pendencias: string[] = [];
    let custoIngredientes = 0;

    /**
     * Soma os comprados do dia/serviço UMA vez. Roda também quando não há
     * cardápio salvo: matriz + previsão já bastam para custear a compra.
     */
    function adicionarComprados(entrada: { data: string; servico: string; base: number; cardapio: string }) {
      const chave = `${entrada.data}|${entrada.servico}`;
      if (compradosPorDia.has(chave)) return;
      compradosPorDia.add(chave);
      const matriz = matrizPorServico.get(entrada.servico);
      if (!matriz) return;
      const dia = diaSemanaISO(entrada.data);
      for (const item of compradosPorMatriz.get(matriz.id) ?? []) {
        if (item.ativo === false) continue;
        if (item.diaSemana !== null && item.diaSemana !== dia) continue;
        const quantidade = quantidadeComprada(entrada.base, item.quantidadePorPax === null ? null : Number(item.quantidadePorPax));
        if (quantidade === null || quantidade <= 0) {
          pendencias.push(`${entrada.data} · ${entrada.servico}: ${item.item} comprado sem porção por hóspede — fora do custo.`);
          continue;
        }
        if (!item.insumoId) {
          pendencias.push(`${entrada.data} · ${entrada.servico}: ${item.item} comprado sem insumo de compra — fora do custo.`);
          continue;
        }
        const preco = dados.precos.porInsumo.get(item.insumoId) ?? null;
        const unidadeInsumo = dados.precos.unidadePorInsumo.get(item.insumoId) ?? null;
        const apurado = custoDoComprado({ quantidade, medida: item.medida, unidadeInsumo, precoUnitario: preco });
        if (apurado.motivo) pendencias.push(`${entrada.data} · ${entrada.servico}: ${item.item} — ${apurado.motivo}.`);
        const custoTotal = apurado.custo ?? 0;
        custoIngredientes += custoTotal;
        itensProjetados.push({
          cardapio: entrada.cardapio,
          data: entrada.data,
          servico: entrada.servico,
          prato: item.item,
          porcoes: quantidade,
          custoPorPorcao: quantidade > 0 ? arredondar(custoTotal / quantidade, 4) : 0,
          custoTotal: arredondar(custoTotal),
          origem: "comprado",
          itemId: item.id,
          apuracao: apurado.custo === null ? "pendente" : "completa",
          unidade: item.medida,
        });
      }
    }

    for (const menu of dados.menus) {
      const previsao = previsaoPorChave.get(`${menu.data}|${menu.servico}`);
      if (!previsao || previsao.ocupacao <= 0) {
        pendencias.push(`${menu.data} · ${menu.servico}: cardápio sem demanda confirmada — fora do CMV projetado.`);
        continue;
      }
      const base = previsao.adultosEquivalentes === null ? previsao.ocupacao : Number(previsao.adultosEquivalentes);
      for (const item of dados.itens.filter((linha) => linha.cardapioId === menu.id)) {
        const ficha = fichaPorId.get(item.fichaId);
        if (!ficha) {
          pendencias.push(`${menu.data} · ${menu.servico}: ficha ${item.fichaNome} não encontrada.`);
          continue;
        }
        const insumos = insumosPorFicha.get(ficha.id) ?? [];
        let custoPorPorcao = 0;
        let semPreco = false;
        let insumosComPreco = 0;
        for (const insumo of insumos) {
          const preco = insumo.insumoId ? dados.precos.porInsumo.get(insumo.insumoId) : undefined;
          if (preco === undefined) { semPreco = true; continue; }
          const quantidadeBruta = Number(insumo.quantidadePorPorcao) * Number(insumo.fatorCorrecao || 1);
          const fator = quantidadeNaUnidadeDoInsumo(1, insumo.unidadeBase, dados.precos.unidadePorInsumo.get(insumo.insumoId!));
          if (fator == null) { semPreco = true; continue; }
          custoPorPorcao += quantidadeBruta * fator * preco;
          insumosComPreco += 1;
        }
        if (semPreco || insumos.length === 0) {
          pendencias.push(`${ficha.nome}: ficha sem preço completo — custo por porção estimado parcialmente.`);
        }
        const usaRateio = item.categoria === "proteina" || item.categoria === "acompanhamento";
        const rateio = usaRateio && item.percentualRateio != null ? Number(item.percentualRateio) / 100 : 1;
        const porcoes = base * Number(item.porcoesPorPax) * rateio;
        const custoTotal = porcoes * custoPorPorcao;
        custoIngredientes += custoTotal;
        itensProjetados.push({
          cardapio: menu.nome,
          data: menu.data,
          servico: menu.servico,
          prato: item.fichaNome,
          porcoes: arredondar(porcoes, 3),
          custoPorPorcao: arredondar(custoPorPorcao, 4),
          custoTotal: arredondar(custoTotal),
          origem: "ficha",
          itemId: item.id,
          apuracao: insumosComPreco === 0 ? "pendente" : semPreco ? "parcial" : "completa",
          unidade: null,
        });
      }

      adicionarComprados({ data: menu.data, servico: menu.servico, base, cardapio: menu.nome });
    }

    // Serviço com previsão e matriz, mas sem cardápio salvo: a compra existe
    // do mesmo jeito e precisa entrar no custo.
    for (const previsao of dados.previsoes) {
      if (previsao.ocupacao <= 0) continue;
      if (filtro.data.servico && previsao.servico !== filtro.data.servico) continue;
      const base = previsao.adultosEquivalentes === null ? previsao.ocupacao : Number(previsao.adultosEquivalentes);
      adicionarComprados({ data: previsao.data, servico: previsao.servico, base, cardapio: "Sem cardápio salvo" });
    }

    const result = calcularCmvProjetado({
      itens: itensProjetados.map((item) => ({ nome: item.prato, porcoes: item.porcoes, custoPorPorcao: item.custoPorPorcao })),
      receitaPrevista: null,
    });

    return res.json({
      periodo: { inicio, fim },
      servico: filtro.data.servico ?? null,
      pendenciasIngredientes: [...new Set(pendencias)],
      itens: itensProjetados.sort((a, b) => b.custoTotal - a.custoTotal),
      custoIngredientes: arredondar(custoIngredientes),
      cmvProjetado: result.cmvProjetado,
      cmvPercentual: null,
      pendencias: [...new Set([...pendencias, ...result.pendencias])],
      metodo: "custo por porção da ficha × porções do cardápio + item comprado (porção × pax × preço do insumo), sobre os adultos equivalentes",
    });
  } catch (error) {
    console.error("[ab-financeiro] projetado", error);
    return res.status(500).json({ error: "Não foi possível projetar o CMV" });
  }
});

// ─── Despesas operacionais ─────────────────────────────────────────────────

router.get("/tenants/:tenantId/ab/financeiro/despesas", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({ dataInicio: dataISO.optional(), dataFim: dataISO.optional() }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Filtro inválido" });
  const inicio = filtro.data.dataInicio ?? `${hojeISO().slice(0, 7)}-01`;
  const fim = filtro.data.dataFim ?? hojeISO();
  try {
    const despesas = await withTenantTx(tenantId, async (tx) => tx
      .select()
      .from(abDespesasRestauranteTable)
      .where(and(
        eq(abDespesasRestauranteTable.tenantId, tenantId),
        gte(abDespesasRestauranteTable.data, inicio),
        lte(abDespesasRestauranteTable.data, fim),
      ))
      .orderBy(asc(abDespesasRestauranteTable.data)));
    return res.json({ periodo: { inicio, fim }, despesas });
  } catch (error) {
    console.error("[ab-financeiro] despesas", error);
    return res.status(500).json({ error: "Não foi possível listar as despesas" });
  }
});

const corpoDespesa = z.object({
  data: dataISO,
  categoria: z.enum(CATEGORIAS),
  descricao: z.string().trim().max(255).nullable().optional(),
  valor: z.number().min(0).max(1_000_000_000),
  centroCustoId: z.string().uuid().nullable().optional(),
}).strict();

router.post("/tenants/:tenantId/ab/financeiro/despesas", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = corpoDespesa.safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Despesa inválida", fields: camposInvalidos(entrada.error) });
  try {
    const [despesa] = await withTenantTx(tenantId, async (tx) => tx.insert(abDespesasRestauranteTable).values({
      tenantId,
      data: entrada.data.data,
      categoria: entrada.data.categoria,
      descricao: entrada.data.descricao ?? null,
      valor: entrada.data.valor.toFixed(2),
      centroCustoId: entrada.data.centroCustoId ?? null,
      origem: "manual",
      createdBy: req.user?.sub ?? null,
    }).returning());
    return res.status(201).json(despesa);
  } catch (error) {
    console.error("[ab-financeiro] criar despesa", error);
    return res.status(500).json({ error: "Não foi possível registrar a despesa" });
  }
});

export default router;
