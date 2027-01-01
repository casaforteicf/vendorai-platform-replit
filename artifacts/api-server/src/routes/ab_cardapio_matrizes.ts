import { podeAtualizarSerie } from "../lib/ab/serie-matriz.js";
import {programacao,gravacao,vazio,chaveItem,calcularPreparo} from "../lib/ab/programacao.js";
import { repetirSemana } from "../lib/ab/repetir-semana.js";
import { consumoPorPorcao } from "../lib/ab/custo-item.js";
import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { alinharPrevisoes, usaOcupacaoDoDia } from "../lib/ab/ocupacao-aj.js";
import { createHash } from "node:crypto";
import { Router, type IRouter } from "express";
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abCardapioItensTable,
  abCardapioMatrizItensTable,
  abCardapioMatrizesTable,
  abCardapioQuantitativosTable,
  abCardapiosTable,
  abBriffingPrevisoesTable,
  abFichasTecnicasTable,
  abFichaInsumosTable,
  abOcupacaoDiariaTable,
  insumosTable,
  abParametrosTable, abParametrosHistoricoTable, abProducaoOrdensTable, abRequisicoesTable,
  abSobrasTable,
} from "@workspace/db";
import { abAllowed, tenantEscritaAb, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import { parseMatrizCardapio } from "../lib/ab/matriz-cardapio.js";
import { calcularDemandaServico, composicaoPrevista } from "../lib/ab/demanda.js";
import { consolidarConfiguracao, numeroParametro, percentualParaFracao } from "../lib/ab/parametros.js";
import {
  calcularQuantitativo,
  diaSemanaISO,
  entradaDemandaDoServico,
  gramaturaDoGrupo,
  grupoDoItem,
  ROTULO_GRUPO,
  type GramaturasModelo,
  type ResultadoQuantitativo,
} from "../lib/ab/quantitativo-cardapio.js";
import { sugerirPercentual, type OcorrenciaSobra } from "../lib/ab/sugestao-porcentagem.js";
import { dataBaseOcupacao } from "../lib/ab/ocupacao-servico.js";
import { redistribuirGrupo } from "../lib/ab/percentual-grupo.js";
import { custoDoComprado, quantidadeComprada, quantidadeNaUnidadeDoInsumo } from "../lib/ab/comprado-custo.js";

const router: IRouter = Router();

/**
 * Importação da matriz semanal de cardápio.
 *
 * Fluxo obrigatório (item 6 da missão): receber → identificar → extrair →
 * estruturar → apontar pendências → prévia → confirmação → gravar com autoria.
 *
 * A prévia é a MESMA função que a gravação usa. Não existe caminho em que o
 * que o operador revisou difira do que foi persistido.
 *
 * A finalidade (almoço/jantar/semana alternada) NÃO é presumida: a matriz
 * nasce com `servico='outro'` e `finalidadeConfirmada=false`. Só depois de
 * confirmação humana ela pode gerar cardápio de um serviço.
 */

const SERVICOS = [
  "cafe_manha",
  "lanche_manha",
  "almoco",
  "lanche_tarde",
  "jantar",
  "refeitorio",
  "refeitorio_noite",
  "evento",
  "outro",
] as const;

const corpoPrevia = z.object({
  texto: z.string().min(1, "Cole o conteúdo da matriz").max(2_000_000),
  nome: z.string().trim().min(1).max(120).optional(),
  origem: z.enum(["upload_markdown", "colagem", "upload_csv", "outra_origem"]).optional(),
  origemNomeArquivo: z.string().trim().max(255).nullable().optional(),
}).strict();

const corpoCriacao = corpoPrevia.extend({
  nome: z.string().trim().min(1).max(120),
  observacao: z.string().trim().max(2000).nullable().optional(),
}).strict();

const corpoEdicao = z.object({
  nome: z.string().trim().min(1).max(120).optional(),
  servico: z.enum(SERVICOS).optional(),
  finalidadeConfirmada: z.boolean().optional(),
  status: z.enum(["rascunho", "confirmada", "arquivada"]).optional(),
  observacao: z.string().trim().max(2000).nullable().optional(),
}).strict();

const corpoVinculo = z.object({
  fichaId: z.string().uuid().nullable().optional(),
  /** Item comprado pronto do fornecedor: dispensa ficha de produção. */
  comprado: z.boolean().optional(),
  /** Insumo de compra (catálogo) do item comprado — base do custo. */
  insumoId: z.string().uuid().nullable().optional(),
  item: z.string().trim().min(1).max(500).optional(),
  tipo: z.string().trim().min(1).max(120).optional(),
  posicao: z.string().trim().max(20).nullable().optional(),
  diaSemana: z.number().int().min(1).max(7).nullable().optional(),
  // Quantitativo do modelo: fatia do grupo OU porção por pessoa (nunca as duas).
  porcentagem: z.number().min(0).max(100).nullable().optional(),
  quantidadePorPax: z.number().min(0).max(1000).nullable().optional(),
  medida: z.enum(["g", "kg", "unidade", "fatia", "porcao", "litro", "inteira"]).nullable().optional(),
  diasProducao: z.string().trim().max(120).nullable().optional(),
  ativo: z.boolean().optional(),
}).strict()
  .refine((valor) => Object.values(valor).some((v) => v !== undefined), {
    message: "Informe ao menos um campo para alterar",
  })
  .refine((valor) => !(valor.porcentagem != null && valor.quantidadePorPax != null), {
    message: "Informe percentual OU porção por hóspede — os dois juntos não fazem sentido.",
  });

const corpoItemNovo = z.object({
  secao: z.enum(["buffet", "churrasco", "saladas", "refeitorio"]),
  posicao: z.string().trim().max(20).nullable().optional(),
  tipo: z.string().trim().min(1).max(120),
  diaSemana: z.number().int().min(1).max(7).nullable().optional(),
  item: z.string().trim().min(1).max(500),
  fichaId: z.string().uuid().nullable().optional(),
}).strict();

const corpoGeracao = z.object({
  data: z.iso.date(),
}).strict();

const corpoAplicarSugestoes = z.object({
  normalizar: z.literal(true).optional(),
  itens: z.array(z.object({
    matrizItemId: z.string().uuid(),
    porcentagem: z.number().min(0).max(100),
  }).strict()).min(1).max(200),
}).strict();

function hashDocumento(texto: string): string {
  // Normaliza quebra de linha/CRLF: o mesmo arquivo salvo em Windows e Linux
  // tem o mesmo hash e não vira matriz duplicada.
  return createHash("sha256").update(texto.replace(/\r\n/g, "\n")).digest("hex");
}

function detalheMatriz(tx: any, tenantId: string, matrizId: string) {
  return (async () => {
    const [matriz] = await tx
      .select()
      .from(abCardapioMatrizesTable)
      .where(and(eq(abCardapioMatrizesTable.tenantId, tenantId), eq(abCardapioMatrizesTable.id, matrizId)));
    if (!matriz) return null;
    const itens = await tx
      .select()
      .from(abCardapioMatrizItensTable)
      .where(and(eq(abCardapioMatrizItensTable.tenantId, tenantId), eq(abCardapioMatrizItensTable.matrizId, matrizId)))
      .orderBy(asc(abCardapioMatrizItensTable.ordem));
    return { ...matriz, itens };
  })();
}

type ContextoDia = {
  diaSemana: number;
  paxHospedes: number;
  paxRefeitorio: number;
  gramaturas: GramaturasModelo;
  tolerancia: number;
  avisos: string[];
};

/** Gramaturas aprovadas do hotel, com override por serviço quando existir. */
function gramaturasDosParametros(
  config: ReturnType<typeof consolidarConfiguracao>,
  servico: string,
): GramaturasModelo {
  return {
    proteina: numeroParametro(config, "buffet.gramatura.proteina", servico) ?? 300,
    friosEmbutidos: numeroParametro(config, "buffet.gramatura.frios_embutidos", servico),
    sobremesas: numeroParametro(config, "buffet.gramatura.sobremesas", servico),
    cereais: numeroParametro(config, "buffet.gramatura.cereais", servico),
    leguminosas: numeroParametro(config, "buffet.gramatura.leguminosas", servico),
    massas: numeroParametro(config, "buffet.gramatura.massas", servico),
    raizesTuberculos: numeroParametro(config, "buffet.gramatura.raizes_tuberculos", servico),
    hortalicas: numeroParametro(config, "buffet.gramatura.hortalicas", servico),
    folhas: numeroParametro(config, "buffet.gramatura.folhas", servico),
    frutas: numeroParametro(config, "buffet.gramatura.frutas", servico),
    laticiniosOvos: numeroParametro(config, "buffet.gramatura.laticinios_ovos", servico),
    acompanhamento: numeroParametro(config, "buffet.gramatura.acompanhamento", servico) ?? 150,
    salada: numeroParametro(config, "buffet.gramatura.salada", servico) ?? 60,
    refeitorioProteina: numeroParametro(config, "refeitorio.gramatura.proteina", servico) ?? 150,
    refeitorioAcompanhamento: numeroParametro(config, "refeitorio.gramatura.acompanhamento", servico) ?? 100,
    refeitorioSalada: numeroParametro(config, "refeitorio.gramatura.salada", servico) ?? 30,
  };
}

/**
 * Pax de produção do dia.
 *
 * Mesma regra do briefing automático: equivalência infantil, adesão e margem
 * vêm dos parâmetros do serviço. `equivalentesPrevistos` já embute tudo isso —
 * usar `ocupacao` cru aqui superdimensionaria a produção de todo dia.
 */
async function carregarContextoDia(
  tx: any,
  tenantId: string,
  matriz: { servico: string },
  data: string,
): Promise<ContextoDia> {
  // Café, lanche da manhã e almoço usam a ocupação da véspera (diária após 15h).
  const aj = await usaOcupacaoDoDia(tx, tenantId);
  const dataOcupacao = aj ? data : dataBaseOcupacao(data, matriz.servico);
  const [linhasParametros, ocupacoes, previsoes] = await Promise.all([
    tx.select({ chave: abParametrosTable.chave, servico: abParametrosTable.servico, valor: abParametrosTable.valor })
      .from(abParametrosTable)
      .where(eq(abParametrosTable.tenantId, tenantId)),
    tx.select().from(abOcupacaoDiariaTable).where(and(
      eq(abOcupacaoDiariaTable.tenantId, tenantId),
      eq(abOcupacaoDiariaTable.data, dataOcupacao),
    )).limit(1),
    tx.select().from(abBriffingPrevisoesTable).where(and(
      eq(abBriffingPrevisoesTable.tenantId, tenantId),
      eq(abBriffingPrevisoesTable.data, data),
      eq(abBriffingPrevisoesTable.servico, matriz.servico),
    )).limit(1),
  ]);
  const config = consolidarConfiguracao(linhasParametros);
  const servico = z.enum(SERVICOS).parse(matriz.servico);
  const avisos: string[] = [];
  const ocupacao = ocupacoes[0];

  const entrada = entradaDemandaDoServico(ocupacao, servico, config, data);
  let paxHospedes = 0;
  if (entrada) {
    const demanda = calcularDemandaServico(entrada, {
      servico,
      adesao: aj ? 1 : percentualParaFracao(numeroParametro(config, "demanda.adesao", servico)) ?? 1,
      equivalenciaInfantil: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil", servico)),
      equivalenciaInfantil06: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil_0_6", servico)),
      equivalenciaInfantil712: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil_7_12", servico)),
      margemSeguranca: aj ? 0 : percentualParaFracao(numeroParametro(config, "demanda.margem_seguranca", servico)),
    });
    const equivalentes = demanda.pessoasPrevistas === null ? null : composicaoPrevista(entrada, demanda, Math.ceil(demanda.pessoasPrevistas)).equivalentes;
    paxHospedes = Math.max(Number(equivalentes ?? 0), 0);
  } else if (servico !== "refeitorio" && servico !== "refeitorio_noite") {
    avisos.push("Ocupação pendente. Não utilizar o quantitativo para produção.");
  }

  // Refeitório tem pax próprio (colaboradores), independente da ocupação de
  // hóspedes — o mesmo arquivo de matriz traz o bloco do refeitório.
  const equipe = entradaDemandaDoServico(ocupacao,
    servico==="refeitorio_noite" || servico==="jantar" ? "refeitorio_noite":"refeitorio", config, data);
  const paxRefeitorio = equipe?.funcionarios ?? 0;
  if (!equipe && servico.startsWith("refeitorio")) avisos.push("Quantidade de refeições internas pendente.");

  const previsao = (await alinharPrevisoes<typeof abBriffingPrevisoesTable.$inferSelect>(tx, tenantId, previsoes, aj))[0];
  if ((!aj || entrada) && previsao?.adultosEquivalentes != null && Number.isFinite(Number(previsao.adultosEquivalentes))) {
    paxHospedes = Math.max(0, Number(previsao.adultosEquivalentes));
  }
  const gramaturas = gramaturasDosParametros(config, servico);

  return {
    diaSemana: diaSemanaISO(data),
    paxHospedes,
    paxRefeitorio,
    gramaturas,
    tolerancia: numeroParametro(config, "buffet.tolerancia_percentual", servico) ?? 0.01,
    avisos,
  };
}

async function calcularDia(
  tx: any,
  tenantId: string,
  matriz: any,
  data: string,
): Promise<{ contexto: ContextoDia; resultado: ResultadoQuantitativo }> {
  const contexto = await carregarContextoDia(tx, tenantId, matriz, data);
  const resultado = calcularQuantitativo({
    itens: matriz.itens,
    diaSemana: contexto.diaSemana,
    paxHospedes: contexto.paxHospedes,
    paxRefeitorio: contexto.paxRefeitorio,
    gramaturas: contexto.gramaturas,
    toleranciaPercentual: contexto.tolerancia,
  });
  return { contexto, resultado };
}

/**
 * Congela o quantitativo do dia.
 *
 * É o "produzido" da conta `consumido = produzido − sobra`. Sem o snapshot,
 * editar o percentual amanhã mudaria retroativamente o que já foi produzido e
 * a sugestão perderia a base de comparação.
 */
async function gravarQuantitativo(
  tx: any,
  tenantId: string,
  matriz: any,
  data: string,
  userId: string,
): Promise<ResultadoQuantitativo> {
  const { resultado } = await calcularDia(tx, tenantId, matriz, data);
  const linhas = resultado.itens.map((item) => ({
    tenantId,
    matrizId: matriz.id,
    matrizItemId: item.matrizItemId,
    data,
    servico: matriz.servico,
    secao: item.secao,
    posicao: item.posicao,
    diaSemana: item.diaSemana,
    item: item.item,
    porcentagem: item.porcentagem === null ? null : String(item.porcentagem),
    gramaturaG: item.gramaturaG === null ? null : String(item.gramaturaG),
    paxEquivalente: String(item.base),
    quantidadeG: String(item.quantidadeG ?? 0),
    medida: item.medida,
    quantidadePorPax: item.quantidadePorPax === null ? null : String(item.quantidadePorPax),
    pendencias: item.pendencias,
    geradoPor: userId,
    geradoEm: new Date(),
  }));

  if (linhas.length > 0) {
    await tx
      .insert(abCardapioQuantitativosTable)
      .values(linhas)
      .onConflictDoUpdate({
        target: [
          abCardapioQuantitativosTable.tenantId,
          abCardapioQuantitativosTable.matrizItemId,
          abCardapioQuantitativosTable.data,
        ],
        set: {
          paxEquivalente: sql`excluded.pax_equivalente`,
          quantidadeG: sql`excluded.quantidade_g`,
          porcentagem: sql`excluded.porcentagem`,
          gramaturaG: sql`excluded.gramatura_g`,
          quantidadePorPax: sql`excluded.quantidade_por_pax`,
          pendencias: sql`excluded.pendencias`,
          geradoEm: sql`excluded.gerado_em`,
          geradoPor: sql`excluded.gerado_por`,
        },
      });
  }
  return resultado;
}

// GET /tenants/:tenantId/ab/cardapios/matrizes
router.get("/tenants/:tenantId/ab/cardapios/matrizes", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const matrizes = await withTenantTx(tenantId, async (tx) => {
      const lista = await tx
        .select({
          id: abCardapioMatrizesTable.id,
          nome: abCardapioMatrizesTable.nome,
          origem: abCardapioMatrizesTable.origem,
          origemNomeArquivo: abCardapioMatrizesTable.origemNomeArquivo,
          servico: abCardapioMatrizesTable.servico,
          finalidadeConfirmada: abCardapioMatrizesTable.finalidadeConfirmada,
          status: abCardapioMatrizesTable.status,
          versao: abCardapioMatrizesTable.versao,
          observacao: abCardapioMatrizesTable.observacao,
          createdAt: abCardapioMatrizesTable.createdAt,
          confirmadoEm: abCardapioMatrizesTable.confirmadoEm,
        })
        .from(abCardapioMatrizesTable)
        .where(eq(abCardapioMatrizesTable.tenantId, tenantId))
        .orderBy(asc(abCardapioMatrizesTable.nome));

      const contagens = await tx
        .select({
          matrizId: abCardapioMatrizItensTable.matrizId,
          secao: abCardapioMatrizItensTable.secao,
          total: sql<number>`count(*)::int`,
          vinculados: sql<number>`count(${abCardapioMatrizItensTable.fichaId})::int`,
          comprados: sql<number>`count(*) filter (where ${abCardapioMatrizItensTable.comprado})::int`,
        })
        .from(abCardapioMatrizItensTable)
        .where(eq(abCardapioMatrizItensTable.tenantId, tenantId))
        .groupBy(abCardapioMatrizItensTable.matrizId, abCardapioMatrizItensTable.secao);

      return lista.map((matriz) => {
        const doModelo = contagens.filter((item) => item.matrizId === matriz.id);
        return {
          ...matriz,
          resumo: {
            itens: doModelo.reduce((soma, item) => soma + item.total, 0),
            vinculados: doModelo.reduce((soma, item) => soma + item.vinculados, 0),
            comprados: doModelo.reduce((soma, item) => soma + item.comprados, 0),
            buffet: doModelo.find((item) => item.secao === "buffet")?.total ?? 0,
            churrasco: doModelo.find((item) => item.secao === "churrasco")?.total ?? 0,
            saladas: doModelo.find((item) => item.secao === "saladas")?.total ?? 0,
            refeitorio: doModelo.find((item) => item.secao === "refeitorio")?.total ?? 0,
          },
        };
      });
    });
    if (req.query.referencia === "cafe_manha" && tenantId === "25632d04-dfba-4d51-a43a-554426b12096") {
      return res.json({ matrizes, referenciaCafe });
    }
    return res.json({ matrizes });
  } catch (erro) {
    console.error("[ab-matriz] list", erro);
    return res.status(500).json({ error: "Não foi possível listar as matrizes" });
  }
});

// GET /tenants/:tenantId/ab/cardapios/matrizes/:id
router.get("/tenants/:tenantId/ab/cardapios/matrizes/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Matriz inválida" });
  try {
    const matriz = await withTenantTx(tenantId, (tx) => detalheMatriz(tx, tenantId, String(req.params.id)));
    return matriz ? res.json(matriz) : res.status(404).json({ error: "Matriz não encontrada" });
  } catch (erro) {
    console.error("[ab-matriz] get", erro);
    return res.status(500).json({ error: "Não foi possível carregar a matriz" });
  }
});

// GET /tenants/:tenantId/ab/comprados?data=AAAA-MM-DD&servico=almoco
//
// Itens comprados de fornecedor do dia: o que comprar/separar e quanto custa.
// A base é a PREVISÃO confirmada do serviço (a mesma do custo projetado) —
// porção por hóspede × adultos equivalentes. Sem previsão, sem porção, sem
// insumo, sem preço ou com unidade incompatível, o item continua visível com
// o motivo: nunca custo zero silencioso.
router.get("/tenants/:tenantId/ab/comprados", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({
    data: z.iso.date(),
    servico: z.string().regex(/^[a-z_]{1,40}$/).optional(),
  }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Filtro inválido", fields: camposInvalidos(filtro.error) });

  try {
    const dados = await withTenantTx(tenantId, async (tx) => {
      const matrizes = await tx
        .select()
        .from(abCardapioMatrizesTable)
        .where(and(
          eq(abCardapioMatrizesTable.tenantId, tenantId),
          eq(abCardapioMatrizesTable.finalidadeConfirmada, true),
          eq(abCardapioMatrizesTable.status, "confirmada"),
          filtro.data.servico ? eq(abCardapioMatrizesTable.servico, filtro.data.servico) : undefined,
        ))
        .orderBy(desc(abCardapioMatrizesTable.createdAt));

      // Uma matriz por serviço: a confirmação mais recente é a vigente.
      const porServico = new Map<string, typeof matrizes[number]>();
      for (const matriz of matrizes) if (!porServico.has(matriz.servico)) porServico.set(matriz.servico, matriz);
      if (porServico.size === 0) return { itens: [], pendencias: [], custoTotal: 0 };

      const salvas = await tx
        .select()
        .from(abBriffingPrevisoesTable)
        .where(and(
          eq(abBriffingPrevisoesTable.tenantId, tenantId),
          eq(abBriffingPrevisoesTable.data, filtro.data.data),
        ));
      const previsoes = await alinharPrevisoes(tx, tenantId, salvas);
      const previsaoPorServico = new Map(previsoes.map((previsao) => [previsao.servico, previsao]));

      const matrizIds = [...porServico.values()].map((matriz) => matriz.id);
      const comprados = await tx
        .select()
        .from(abCardapioMatrizItensTable)
        .where(and(
          eq(abCardapioMatrizItensTable.tenantId, tenantId),
          inArray(abCardapioMatrizItensTable.matrizId, matrizIds),
          eq(abCardapioMatrizItensTable.comprado, true),
        ));
      const insumoIds = [...new Set(comprados.map((item) => item.insumoId).filter((id): id is string => Boolean(id)))];
      const insumos = insumoIds.length
        ? await tx
            .select({ id: insumosTable.id, nome: insumosTable.nome, unidade: insumosTable.unidade, precoUnitario: insumosTable.precoUnitario })
            .from(insumosTable)
            .where(and(eq(insumosTable.tenantId, tenantId), inArray(insumosTable.id, insumoIds)))
        : [];
      const insumoPorId = new Map(insumos.map((insumo) => [insumo.id, insumo]));

      const diaSemana = diaSemanaISO(filtro.data.data);
      const itens: Array<Record<string, unknown>> = [];
      const pendencias: string[] = [];
      let custoTotal = 0;

      for (const matriz of porServico.values()) {
        const previsao = previsaoPorServico.get(matriz.servico);
        if (!previsao || previsao.ocupacao <= 0) {
          pendencias.push(`${matriz.servico}: sem previsão de serviço para ${filtro.data.data} — comprados fora do cálculo.`);
          continue;
        }
        const base = previsao.adultosEquivalentes === null ? previsao.ocupacao : Number(previsao.adultosEquivalentes);
        for (const item of comprados.filter((linha) => linha.matrizId === matriz.id)) {
          if (item.ativo === false) continue;
          if (item.diaSemana !== null && item.diaSemana !== diaSemana) continue;

          const qpp = item.quantidadePorPax === null ? null : Number(item.quantidadePorPax);
          const quantidade = quantidadeComprada(base, qpp);
          const insumo = item.insumoId ? insumoPorId.get(item.insumoId) : undefined;
          const preco = insumo?.precoUnitario === null || insumo?.precoUnitario === undefined ? null : Number(insumo.precoUnitario);
          const apurado = quantidade === null || quantidade <= 0
            ? { custo: null, quantidadeNoInsumo: null, motivo: "porção por hóspede não informada" }
            : insumo
              ? custoDoComprado({ quantidade, medida: item.medida, unidadeInsumo: insumo.unidade, precoUnitario: preco })
              : { custo: null, quantidadeNoInsumo: null, motivo: "item sem insumo de compra vinculado" };
          if (apurado.motivo) pendencias.push(`${item.item}: ${apurado.motivo} — fora do custo.`);
          if (apurado.custo !== null) custoTotal += apurado.custo;
          itens.push({
            matrizId: matriz.id,
            matrizItemId: item.id,
            servico: matriz.servico,
            item: item.item,
            secao: item.secao,
            posicao: item.posicao,
            base,
            quantidade: quantidade ?? 0,
            medida: item.medida ?? "unidade",
            insumoId: insumo?.id ?? null,
            insumoNome: insumo?.nome ?? null,
            insumoUnidade: insumo?.unidade ?? null,
            precoUnitario: preco,
            quantidadeNoInsumo: apurado.quantidadeNoInsumo,
            custo: apurado.custo,
            motivo: apurado.motivo,
          });
        }
      }

      return { itens, pendencias: [...new Set(pendencias)], custoTotal: Math.round(custoTotal * 100) / 100 };
    });

    return res.json({ data: filtro.data.data, servico: filtro.data.servico ?? null, ...dados });
  } catch (erro) {
    console.error("[ab-matriz] comprados", erro);
    return res.status(500).json({ error: "Não foi possível listar os itens comprados" });
  }
});

// POST /tenants/:tenantId/ab/cardapios/matrizes/previa
router.post("/tenants/:tenantId/ab/cardapios/ler-briefing",async(req,res)=>{
  const tenantId=tenantEscritaAb(req);
  if(!tenantId)return res.status(403).json({error:"Forbidden"});
  const dado=z.union([
    z.object({arquivo:z.string().min(40).max(14000000),modo:z.enum(["modelo","diario"]).default("modelo"),nome:z.string().max(255).optional()}).strict(),
    z.object({texto:z.string().min(1).max(100000),modo:z.literal("diario")}).strict(),
  ]).safeParse(req.body);
  if(!dado.success)return res.status(422).json({error:"Arquivo inválido ou superior a 10 MB."});
  try{
    const {extrairBriefing,extrairTextoDiario}=await import("../lib/ab/extrair-briefing.js");
    const texto="texto" in dado.data?await extrairTextoDiario(tenantId,dado.data.texto):await extrairBriefing(tenantId,Buffer.from(dado.data.arquivo,"base64"),dado.data.modo,dado.data.nome);
    return res.json({texto});
  }catch{return res.status(422).json({error:"Não foi possível obter uma leitura completa. Confira o arquivo ou cole a tabela."});}
});

const agendaPath="/tenants/:tenantId/ab/cardapios/matrizes/:id/programacao";
router.get(agendaPath,async(req,res)=>{
  const tenantId=resolveRouteTenant(req);
  if(!tenantId||!abAllowed(req,tenantId))return res.status(403).json({error:"Forbidden"});
  const data=z.iso.date().safeParse(req.query.data);
  if(!data.success)return res.status(422).json({error:"Data inválida."});
  try{
    const resposta=await withTenantTx(tenantId,async tx=>{
      const modelo=await detalheMatriz(tx,tenantId,String(req.params.id));
      if(!modelo)return null;
      const plano=programacao.parse(modelo.programacao??vazio);
      const contexto=await carregarContextoDia(tx,tenantId,modelo,data.data);
      const pax=contexto.avisos.length?null:modelo.servico.startsWith("refeitorio")?contexto.paxRefeitorio:contexto.paxHospedes;
      const dia=diaSemanaISO(data.data);
      const itens=modelo.itens.filter((i:any)=>i.ativo && (i.diaSemana===dia||i.diaSemana===null))
        .map((i:any)=>({item:i.item,tipo:i.tipo,unidade:i.medida,fator:i.quantidadePorPax}));
      return {plano,pax,itens,quantidades:plano.preparos.map(p=>calcularPreparo(p,data.data,pax)??null)};
    });
    return resposta?res.json(resposta):res.status(404).json({error:"Modelo não encontrado."});
  }catch{return res.status(500).json({error:"Falha ao consultar a programação."});}
});
router.put(agendaPath,async(req,res)=>{
  const tenantId=tenantEscritaAb(req);
  if(!tenantId)return res.status(403).json({error:"Forbidden"});
  const body=gravacao.safeParse(req.body);
  if(!body.success)return res.status(422).json({error:"Confira dias, horários, nomes e quantidades.",fields:camposInvalidos(body.error)});
  const {plano,itens,origem}=body.data;
  try{
    const resultado=await withTenantTx(tenantId,async tx=>{
      const m=abCardapioMatrizesTable,t=abCardapioMatrizItensTable;
      const matrizId=String(req.params.id);
      const onde=and(eq(m.tenantId,tenantId),eq(m.id,matrizId));
      const [modelo]=await tx.select().from(m).where(onde).for("update");
      if(!modelo||modelo.status!=="confirmada"||!modelo.finalidadeConfirmada)return null;
      const atual=programacao.parse(modelo.programacao??vazio);
      if(atual.revisao!==plano.revisao)return {conflito:true};
      const anteriores=await tx.select().from(t).where(and(eq(t.tenantId,tenantId),eq(t.matrizId,matrizId)));
      let ordem=0,preservados=0;
      const chaves=new Set<string>();
      for(const i of anteriores){
        ordem=Math.max(ordem,i.ordem);
        chaves.add(chaveItem(i.tipo,i.item,i.diaSemana??0));
      }
      const novos:(typeof t.$inferInsert)[]=[];
      for(const i of itens){
        const tipo=i.segmento===i.grupo?i.grupo:i.segmento+" · "+i.grupo;
        for(const diaSemana of i.dias){
          const chave=chaveItem(tipo,i.item,diaSemana);
          if(chaves.has(chave)||chaves.has(chaveItem(tipo,i.item,0))){preservados++;continue;}
          chaves.add(chave);
          novos.push({tenantId,matrizId,item:i.item,tipo,diaSemana,ordem:++ordem,
            secao:modelo.servico.startsWith("refeitorio")?"refeitorio":i.segmento.toLowerCase()==="saladas"?"saladas":"buffet",
            quantidadePorPax:i.fator==null?null:String(i.fator),medida:i.unidade});
        }
      }
      for(let i=0;i<novos.length;i+=100)await tx.insert(t).values(novos.slice(i,i+100));
      const proximo={...plano,revisao:plano.revisao+1};
      await tx.update(m).set({programacao:proximo,updatedAt:new Date()}).where(onde);
      await tx.insert(abParametrosHistoricoTable).values({tenantId,escopo:"tenant",chave:"cardapio.programacao."+matrizId,
        valorAnterior:atual,valorNovo:{...proximo,origem,inclusoes:novos.map(n=>n.ordem)},alteradoPor:req.user!.sub});
      return {criados:novos.length,preservados};
    });
    if(!resultado)return res.status(404).json({error:"Escolha um modelo confirmado."});
    if("conflito" in resultado)return res.status(409).json({error:"O modelo foi alterado. Reabra antes de salvar."});
    return res.json(resultado);
  }catch{return res.status(500).json({error:"A programação não foi gravada."});}
});

router.post("/tenants/:tenantId/ab/cardapios/matrizes/:id/repetir-semana",async(req,res)=>{
  const tenantId=tenantEscritaAb(req);
  if(!tenantId) return res.status(403).json({error:"Forbidden"});
  const dia=z.number().int().min(1).max(7);
  const entrada=z.object({origem:dia,destinos:z.array(dia).min(1).max(6)}).strict().safeParse(req.body);
  const matrizId=String(req.params.id);
  if(!entrada.success || !z.string().uuid().safeParse(matrizId).success || entrada.data.destinos.includes(entrada.data.origem))
    return res.status(422).json({error:"Confira os dias e o modelo."});
  const {origem,destinos}=entrada.data;
  try{
    const resultado=await withTenantTx(tenantId,async tx=>{
      const m=abCardapioMatrizesTable;
      const [modelo]=await tx.select({id:m.id}).from(m).where(and(eq(m.tenantId,tenantId),eq(m.id,matrizId))).for("update");
      if(!modelo) return null;
      const t=abCardapioMatrizItensTable;
      const linhas=await tx.select().from(t).where(and(eq(t.tenantId,tenantId),eq(t.matrizId,matrizId))).orderBy(asc(t.ordem));
      const {novas,preservados}=repetirSemana(linhas,origem,destinos);
      let ordem=linhas.reduce((n,l)=>Math.max(n,l.ordem??0),0);
      for(let i=0;i<novas.length;i+=100){
        await tx.insert(t).values(novas.slice(i,i+100).map(l=>({
          ...l,id:crypto.randomUUID(),tenantId,matrizId,ordem:++ordem,createdAt:new Date(),updatedAt:new Date()
        })));
      }
      return {criados:novas.length,preservados};
    });
    if(!resultado) return res.status(404).json({error:"Modelo não encontrado."});
    return res.json(resultado);
  }catch{return res.status(500).json({error:"Não foi possível repetir o modelo."});}
});

router.post("/tenants/:tenantId/ab/cardapios/matrizes/manual",async(req,res)=>{
  const tenantId = tenantEscritaAb(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const entrada=z.object({nome:z.string().trim().min(2).max(100),servico:z.enum(SERVICOS)}).strict().safeParse(req.body);
  if(!entrada.success || entrada.data.servico==="outro")return res.status(422).json({error:"Escolha um serviço e informe o nome."});
  const {nome,servico}=entrada.data;
  try{
    const id=await withTenantTx(tenantId,async tx=>{
      const origemHash=hashDocumento("manual|"+servico+"|"+nome.toLowerCase());
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${tenantId+origemHash},0))`);
      const [anterior]=await tx.select({id:abCardapioMatrizesTable.id}).from(abCardapioMatrizesTable)
        .where(and(eq(abCardapioMatrizesTable.tenantId,tenantId),eq(abCardapioMatrizesTable.origemHash,origemHash)));
      if(anterior)return anterior.id;
      const id=crypto.randomUUID();
      await tx.insert(abCardapioMatrizesTable).values({id,tenantId,nome,servico,origem:"outra_origem",origemHash,
        finalidadeConfirmada:false,status:"rascunho",createdBy:req.user!.sub});
      return id;
    });
    return res.json({id});
  }catch{return res.status(500).json({error:"Não foi possível iniciar o cardápio."});}
});

router.post("/tenants/:tenantId/ab/cardapios/matrizes/previa", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const parsed = corpoPrevia.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Documento inválido", fields: camposInvalidos(parsed.error) });
  try {
    const matriz = parseMatrizCardapio(parsed.data.texto);
    return res.json({
      ...matriz,
      origemHash: hashDocumento(parsed.data.texto),
      // Nada foi gravado: a prévia é só leitura.
      gravado: false,
    });
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : "Não foi possível ler a matriz";
    return res.status(422).json({ error: mensagem });
  }
});

// POST /tenants/:tenantId/ab/cardapios/matrizes
router.post("/tenants/:tenantId/ab/cardapios/matrizes", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const parsed = corpoCriacao.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Matriz inválida", fields: camposInvalidos(parsed.error) });

  let matriz;
  try {
    matriz = parseMatrizCardapio(parsed.data.texto);
  } catch (erro) {
    return res.status(422).json({ error: erro instanceof Error ? erro.message : "Documento inválido" });
  }

  const origemHash = hashDocumento(parsed.data.texto);
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [existente] = await tx
        .select()
        .from(abCardapioMatrizesTable)
        .where(and(eq(abCardapioMatrizesTable.tenantId, tenantId), eq(abCardapioMatrizesTable.origemHash, origemHash)));
      if (existente) {
        const detalhe = await detalheMatriz(tx, tenantId, existente.id);
        return { matriz: detalhe, reutilizada: true };
      }

      const [criada] = await tx
        .insert(abCardapioMatrizesTable)
        .values({
          id: crypto.randomUUID(),
          tenantId,
          nome: parsed.data.nome,
          origem: parsed.data.origem ?? "colagem",
          origemNomeArquivo: parsed.data.origemNomeArquivo ?? null,
          origemHash,
          // Finalidade não presumida — ver comentário do topo.
          servico: "outro",
          finalidadeConfirmada: false,
          status: "rascunho",
          observacao: parsed.data.observacao ?? null,
          createdBy: req.user!.sub,
        })
        .returning();

      await tx.insert(abCardapioMatrizItensTable).values(
        matriz.itens.map((item) => ({
          id: crypto.randomUUID(),
          tenantId,
          matrizId: criada!.id,
          secao: item.secao,
          posicao: item.posicao,
          tipo: item.tipo,
          diaSemana: item.diaSemana,
          item: item.item,
          destinoSobra: item.destinoSobra,
          ordem: item.ordem,
        })),
      );

      return { matriz: await detalheMatriz(tx, tenantId, criada!.id), reutilizada: false };
    });
    return res.status(resultado.reutilizada ? 200 : 201).json({
      ...resultado,
      resumo: matriz.resumo,
      avisos: matriz.avisos,
    });
  } catch (erro) {
    console.error("[ab-matriz] create", erro);
    return res.status(500).json({ error: "Não foi possível gravar a matriz" });
  }
});

// PATCH /tenants/:tenantId/ab/cardapios/matrizes/:id
router.patch("/tenants/:tenantId/ab/cardapios/matrizes/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Matriz inválida" });
  const parsed = corpoEdicao.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Alteração inválida", fields: camposInvalidos(parsed.error) });
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [atual] = await tx
        .select()
        .from(abCardapioMatrizesTable)
        .where(and(eq(abCardapioMatrizesTable.tenantId, tenantId), eq(abCardapioMatrizesTable.id, String(req.params.id))));
      if (!atual) return { erro: "nao_encontrada" as const };

      const servico = parsed.data.servico ?? atual.servico;
      const finalidadeConfirmada = parsed.data.finalidadeConfirmada ?? atual.finalidadeConfirmada;
      const status = parsed.data.status ?? atual.status;

      if (finalidadeConfirmada && servico === "outro") {
        return { erro: "servico_pendente" as const };
      }
      if (status === "confirmada" && !finalidadeConfirmada) {
        return { erro: "finalidade_pendente" as const };
      }

      await tx
        .update(abCardapioMatrizesTable)
        .set({
          nome: parsed.data.nome ?? atual.nome,
          servico,
          finalidadeConfirmada,
          status,
          observacao: parsed.data.observacao === undefined ? atual.observacao : parsed.data.observacao,
          confirmadoPor: finalidadeConfirmada && !atual.finalidadeConfirmada ? req.user!.sub : atual.confirmadoPor,
          confirmadoEm: finalidadeConfirmada && !atual.finalidadeConfirmada ? new Date() : atual.confirmadoEm,
          updatedAt: new Date(),
        })
        .where(and(eq(abCardapioMatrizesTable.tenantId, tenantId), eq(abCardapioMatrizesTable.id, atual.id)));

      return { matriz: await detalheMatriz(tx, tenantId, atual.id) };
    });

    if ("erro" in resultado) {
      if (resultado.erro === "nao_encontrada") return res.status(404).json({ error: "Matriz não encontrada" });
      if (resultado.erro === "servico_pendente") {
        return res.status(422).json({ error: "Informe o serviço (almoço, jantar…) antes de confirmar a finalidade da matriz." });
      }
      return res.status(422).json({ error: "Confirme a finalidade antes de marcar a matriz como confirmada." });
    }
    return res.json(resultado);
  } catch (erro) {
    console.error("[ab-matriz] patch", erro);
    return res.status(500).json({ error: "Não foi possível alterar a matriz" });
  }
});

const precoItem = z.number().min(0.00001).max(1e8).multipleOf(0.00001);
const produtoItem = z.object({
  id: z.string().min(1).max(120).nullable(),
  nome: z.string().trim().min(1).max(120),
  unidade: z.string().min(1).max(30),
  preco: precoItem,
  kgReferencia: z.number().min(0.000001).max(100000).multipleOf(0.000001).optional(),
    kgAnterior: z.number().nullable().optional(),
  anterior: z.number().nullable(),
  atualizar: z.boolean(),
}).strict();
const custoItem = z.object({
  versao: z.string().datetime(),
  porPessoa: z.number().min(0.0001).max(1000).multipleOf(0.0001),
  origem: z.discriminatedUnion("tipo", [
    z.object({ tipo: z.literal("comprado"), produto: produtoItem,
      medida: z.enum(["unidade", "kg", "g", "litro"]) }).strict(),
    z.object({ tipo: z.literal("ficha"), id: z.string().uuid(), precos: z.array(produtoItem).max(200) }).strict(),
    z.object({ tipo: z.literal("nova"), nome: z.string().trim().min(2).max(120),
      rendimento: z.number().int().min(1).max(100000),
      peso: z.number().min(0.001).max(100000).multipleOf(0.001).nullable(),
      preparo: z.string().trim().min(1).max(10000), validar: z.literal(true),
      ingredientes: z.array(z.object({ produto: produtoItem, quantidade: z.number().positive().max(1e7) }).strict()).min(1).max(200),
    }).strict(),
  ]),
}).strict();

class ConflitoItem extends Error {}

router.put("/tenants/:tenantId/ab/cardapios/matrizes/:id/itens/:itemId/custo", async (req, res) => {
  const tenantId = tenantEscritaAb(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const entrada = custoItem.safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Confira as quantidades e os preços. Informe valores positivos." });
  const { origem, porPessoa, versao } = entrada.data;
  if (origem.tipo !== "comprado" && Number(porPessoa.toFixed(3)) !== porPessoa)
    return res.status(422).json({ error: "Use até 3 casas decimais em porções por pessoa." });
  const matrizId = String(req.params.id);
  const itemId = String(req.params.itemId);
  try {
    await withTenantTx(tenantId, async tx => {
      const m = abCardapioMatrizesTable;
      const i = abCardapioMatrizItensTable;
      const f = abFichasTecnicasTable;
      const s = insumosTable;
      const [modelo] = await tx.select().from(m).where(and(eq(m.tenantId, tenantId), eq(m.id, matrizId))).for("share");
      if (modelo?.status !== "confirmada" || !modelo.finalidadeConfirmada) throw new ConflitoItem("Modelo indisponível.");
      const alvo = and(eq(i.tenantId, tenantId), eq(i.matrizId, matrizId), eq(i.id, itemId));
      const [item] = await tx.select().from(i).where(alvo).for("update");
      if (!item?.ativo || item.updatedAt.getTime() !== Date.parse(versao)) throw new ConflitoItem("Item alterado. Feche e abra novamente.");
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"ab-item:" + tenantId}))`);
      const catalogo = and(eq(s.tenantId, tenantId), eq(s.catalogo, "restaurante"));
      async function produto(p: z.infer<typeof produtoItem>) {
        const valores = { ...(p.kgReferencia != null ? {kgReferencia:String(p.kgReferencia)} : {}), precoUnitario: String(p.preco), origemPreco: "manual", precoAtualizadoEm: new Date(), precoValidade: null };
        if (p.id) {
          const filtro = and(catalogo, eq(s.id, p.id));
          const [atual] = await tx.select().from(s).where(filtro).for("update");
          if (!atual || atual.unidade !== p.unidade || atual.nome !== p.nome ||
              (atual.precoUnitario == null ? null : Number(atual.precoUnitario)) !== p.anterior)
            throw new ConflitoItem("Catálogo alterado. Reabra o item.");
          if (p.kgReferencia != null && (atual.kgReferencia == null ? null : Number(atual.kgReferencia)) !== p.kgAnterior)
            throw new ConflitoItem("Peso alterado. Reabra o item.");
          if (p.anterior !== p.preco || (p.kgReferencia != null && p.kgReferencia !== p.kgAnterior)) {
            if (!p.atualizar) throw new ConflitoItem("Confirme a alteração de preço no catálogo.");
            const [gravado] = await tx.update(s).set(valores).where(filtro).returning({preco:s.precoUnitario});
            if (Number(gravado?.preco) !== p.preco) throw new ConflitoItem("O catálogo não preservou os centavos. Nenhum preço foi alterado.");
          }
          return atual;
        }
        if (!["kg","g","l","ml","un"].includes(p.unidade)) throw new ConflitoItem("Unidade inválida.");
        const [duplicado] = await tx.select({ id: s.id }).from(s).where(and(catalogo, sql`lower(trim(${s.nome})) = lower(${p.nome})`));
        if (duplicado) throw new ConflitoItem(p.nome + " já existe. Selecione no catálogo.");
        if (!tenantId) throw new ConflitoItem("Empresa indisponível.");
        const [novo] = await tx.insert(s).values({ tenantId, catalogo: "restaurante", nome: p.nome, unidade: p.unidade, ...valores }).returning();
        if (!novo || Number(novo.precoUnitario) !== p.preco) throw new ConflitoItem("Falha ao cadastrar o preço exato do insumo.");
        return novo;
      }
      let fichaId: string | null = null;
      let insumoId: string | null = null;
      if (origem.tipo === "comprado") {
        if (quantidadeNaUnidadeDoInsumo(porPessoa, origem.medida, origem.produto.unidade) === null)
          throw new ConflitoItem("Unidades de compra e consumo incompatíveis.");
        insumoId = (await produto(origem.produto)).id;
      } else if (origem.tipo === "ficha") {
        const [ficha] = await tx.select().from(f).where(and(eq(f.tenantId, tenantId), eq(f.id, origem.id))).for("share");
        if (!ficha?.ativo || ficha.status !== "validada") throw new ConflitoItem("Selecione uma ficha ativa e validada.");
        fichaId = ficha.id;
        if (origem.precos.length) {
          const ingredientes = await tx.select().from(abFichaInsumosTable)
            .where(and(eq(abFichaInsumosTable.tenantId, tenantId), eq(abFichaInsumosTable.fichaId, ficha.id)));
          const ids = new Set(ingredientes.map(v => v.insumoId));
          for (const p of origem.precos) {
            if (!p.id || !ids.delete(p.id)) throw new ConflitoItem("Insumo fora da ficha.");
            await produto(p);
          }
        }
      } else {
        const [repetida] = await tx.select({ id: f.id }).from(f).where(and(eq(f.tenantId, tenantId), sql`lower(trim(${f.nome})) = lower(${origem.nome})`));
        if (repetida) throw new ConflitoItem("Receita já cadastrada. Selecione a ficha ou use outro nome.");
        fichaId = crypto.randomUUID();
        await tx.insert(f).values({ id: fichaId, tenantId, nome: origem.nome, rendimentoPorcoes: String(origem.rendimento),
          pesoPorcaoG: origem.peso == null ? null : String(origem.peso), modoPreparo: origem.preparo, ativo: true, status: "validada",
          revisaoEm: new Date().toISOString().slice(0, 10) });
        const usados = new Set<string>();
        for (const [ordem, linha] of origem.ingredientes.entries()) {
          const insumo = await produto(linha.produto);
          const consumo = consumoPorPorcao(insumo.unidade, linha.quantidade, origem.rendimento);
          if (!consumo || usados.has(insumo.id)) throw new ConflitoItem("Confira a quantidade, unidade ou repetição de " + insumo.nome);
          usados.add(insumo.id);
          await tx.insert(abFichaInsumosTable).values({ tenantId, fichaId, ordem, insumoId: insumo.id, insumoNome: insumo.nome, fatorCorrecao: "1", ...consumo });
        }
      }
      await tx.update(i).set({ comprado: origem.tipo === "comprado", fichaId, insumoId,
        quantidadePorPax: String(porPessoa), porcentagem: null,
        medida: origem.tipo === "comprado" ? origem.medida : "porcao", updatedAt: new Date() }).where(alvo);
    });
    return res.json({ ok: true });
  } catch (erro) {
    if (erro instanceof ConflitoItem) return res.status(409).json({ error: erro.message });
    return res.status(500).json({ error: "Falha ao salvar o item e seu custo." });
  }
});

// PATCH /tenants/:tenantId/ab/cardapios/matrizes/:id/itens/:itemId
router.patch("/tenants/:tenantId/ab/cardapios/matrizes/:id/itens/:itemId", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success || !z.string().uuid().safeParse(req.params.itemId).success) {
    return res.status(422).json({ error: "Matriz ou item inválido" });
  }
  const parsed = corpoVinculo.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Vínculo inválido", fields: camposInvalidos(parsed.error) });
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [item] = await tx
        .select()
        .from(abCardapioMatrizItensTable)
        .where(and(
          eq(abCardapioMatrizItensTable.tenantId, tenantId),
          eq(abCardapioMatrizItensTable.id, String(req.params.itemId)),
          eq(abCardapioMatrizItensTable.matrizId, String(req.params.id)),
        ));
      if (!item) return { erro: "nao_encontrado" as const };

      let ficha: { id: string; nome: string; status: string } | null = null;
      if (parsed.data.fichaId) {
        const [encontrada] = await tx
          .select({ id: abFichasTecnicasTable.id, nome: abFichasTecnicasTable.nome, status: abFichasTecnicasTable.status })
          .from(abFichasTecnicasTable)
          .where(and(eq(abFichasTecnicasTable.tenantId, tenantId), eq(abFichasTecnicasTable.id, parsed.data.fichaId)));
        if (!encontrada) return { erro: "ficha_de_outro_tenant" as const };
        ficha = encontrada;
      }

      const seraComprado = parsed.data.comprado ?? item.comprado;
      if (parsed.data.insumoId) {
        // Insumo só existe em item comprado — senão o custo ficaria ambíguo.
        if (!seraComprado) return { erro: "insumo_sem_comprado" as const };
        const [insumo] = await tx
          .select({ id: insumosTable.id })
          .from(insumosTable)
          .where(and(
            eq(insumosTable.tenantId, tenantId),
            eq(insumosTable.id, parsed.data.insumoId),
            eq(insumosTable.catalogo, "restaurante"),
          ));
        if (!insumo) return { erro: "insumo_de_outro_tenant" as const };
      }

      const alteracoes: Record<string, unknown> = { updatedAt: new Date() };
      if (parsed.data.fichaId !== undefined) {
        alteracoes.fichaId = parsed.data.fichaId;
        // Ficha e "comprado" se excluem: vincular ficha devolve o item à produção.
        if (parsed.data.fichaId !== null) {
          alteracoes.comprado = false;
          alteracoes.insumoId = null;
        }
      }
      if (parsed.data.comprado !== undefined) {
        alteracoes.comprado = parsed.data.comprado;
        // Comprado não tem ficha de produção: o vínculo anterior deixa de valer.
        if (parsed.data.comprado) alteracoes.fichaId = null;
        // Deixou de ser comprado: o insumo de compra perde o sentido.
        else alteracoes.insumoId = null;
      }
      if (parsed.data.insumoId !== undefined) alteracoes.insumoId = parsed.data.insumoId;
      if (parsed.data.item !== undefined) alteracoes.item = parsed.data.item;
      if (parsed.data.tipo !== undefined) alteracoes.tipo = parsed.data.tipo;
      if (parsed.data.posicao !== undefined) alteracoes.posicao = parsed.data.posicao;
      if (parsed.data.diaSemana !== undefined) alteracoes.diaSemana = parsed.data.diaSemana;
      if (parsed.data.medida !== undefined) alteracoes.medida = parsed.data.medida;
      if (parsed.data.diasProducao !== undefined) alteracoes.diasProducao = parsed.data.diasProducao;
      if (parsed.data.ativo !== undefined) alteracoes.ativo = parsed.data.ativo;
      if (parsed.data.porcentagem !== undefined) {
        alteracoes.porcentagem = parsed.data.porcentagem === null ? null : String(parsed.data.porcentagem);
        // Exclusão mútua: optar por rateio desliga a porção por pessoa.
        if (parsed.data.porcentagem !== null) alteracoes.quantidadePorPax = null;
      }
      if (parsed.data.quantidadePorPax !== undefined) {
        alteracoes.quantidadePorPax = parsed.data.quantidadePorPax === null ? null : String(parsed.data.quantidadePorPax);
        if (parsed.data.quantidadePorPax !== null) alteracoes.porcentagem = null;
      }

      const [atualizado] = await tx
        .update(abCardapioMatrizItensTable)
        .set(alteracoes)
        .where(and(eq(abCardapioMatrizItensTable.tenantId, tenantId), eq(abCardapioMatrizItensTable.id, item.id)))
        .returning();

      // Aviso (não bloqueio) quando o grupo deixa de fechar 100%: o operador
      // está montando o modelo, mas o desvio tem de ficar visível.
      let avisoGrupo: string | null = null;
      if (parsed.data.porcentagem !== undefined && parsed.data.porcentagem !== null) {
        const irmaos = await tx
          .select({
            item: abCardapioMatrizItensTable.item,
            secao: abCardapioMatrizItensTable.secao,
            posicao: abCardapioMatrizItensTable.posicao,
            tipo: abCardapioMatrizItensTable.tipo,
            porcentagem: abCardapioMatrizItensTable.porcentagem,
            quantidadePorPax: abCardapioMatrizItensTable.quantidadePorPax,
            comprado: abCardapioMatrizItensTable.comprado,
          })
          .from(abCardapioMatrizItensTable)
          .where(and(
            eq(abCardapioMatrizItensTable.tenantId, tenantId),
            eq(abCardapioMatrizItensTable.matrizId, item.matrizId),
            eq(abCardapioMatrizItensTable.ativo,true),
            sql`${abCardapioMatrizItensTable.diaSemana} IS NOT DISTINCT FROM ${item.diaSemana}`,
          ));
        const grupo = grupoDoItem({
          item: item.item,
          secao: item.secao,
          posicao: item.posicao,
          tipo: item.tipo,
          quantidadePorPax: item.quantidadePorPax === null ? null : Number(item.quantidadePorPax),
          comprado: item.comprado,
        });
        const doGrupo = irmaos.filter((irmao) => grupoDoItem({
          item:irmao.item,
          secao: irmao.secao,
          posicao: irmao.posicao,
          tipo: irmao.tipo,
          quantidadePorPax: irmao.quantidadePorPax === null ? null : Number(irmao.quantidadePorPax),
          comprado: irmao.comprado,
        }) === grupo);
        const soma = doGrupo.reduce((total, irmao) => total + Number(irmao.porcentagem ?? 0), 0);
        if (Math.abs(soma - 100) > 0.01) {
          avisoGrupo = `${ROTULO_GRUPO[grupo]}: os percentuais somam ${Math.round(soma * 100) / 100}%. O esperado é 100%.`;
        }
      }

      return {
        item: atualizado,
        ficha,
        aviso: atualizado.comprado
          ? "Item marcado como comprado de fornecedor: dispensa ficha técnica e fica fora do briefing de produção."
          : ficha && ficha.status !== "validada"
            ? `A ficha "${ficha.nome}" está com status "${ficha.status}" e não libera compra até ser validada.`
            : avisoGrupo,
      };
    });
    if ("erro" in resultado) {
      if (resultado.erro === "nao_encontrado") return res.status(404).json({ error: "Item não encontrado" });
      if (resultado.erro === "insumo_sem_comprado") {
        return res.status(422).json({ error: "Marque o item como comprado antes de escolher o insumo de compra." });
      }
      if (resultado.erro === "insumo_de_outro_tenant") {
        return res.status(422).json({ error: "O insumo informado não existe no catálogo deste hotel" });
      }
      return res.status(422).json({ error: "A ficha informada não existe neste hotel" });
    }
    return res.json(resultado);
  } catch (erro) {
    console.error("[ab-matriz] vincular", erro);
    return res.status(500).json({ error: "Não foi possível vincular a ficha" });
  }
});

// POST /tenants/:tenantId/ab/cardapios/matrizes/:id/itens
router.post("/tenants/:tenantId/ab/cardapios/matrizes/:id/itens", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Matriz inválida" });
  const parsed = corpoItemNovo.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Item inválido", fields: camposInvalidos(parsed.error) });
  try {
    const item = await withTenantTx(tenantId, async (tx) => {
      const [matriz] = await tx.select({ id: abCardapioMatrizesTable.id }).from(abCardapioMatrizesTable)
        .where(and(eq(abCardapioMatrizesTable.tenantId, tenantId), eq(abCardapioMatrizesTable.id, String(req.params.id))));
      if (!matriz) return null;
      if(parsed.data.fichaId){
        const [ficha]=await tx.select({id:abFichasTecnicasTable.id}).from(abFichasTecnicasTable)
          .where(and(eq(abFichasTecnicasTable.tenantId,tenantId),eq(abFichasTecnicasTable.id,parsed.data.fichaId)));
        if(!ficha)return null;
      }
      const [max] = await tx.select({ ordem: sql<number>`coalesce(max(${abCardapioMatrizItensTable.ordem}), -1)` })
        .from(abCardapioMatrizItensTable)
        .where(and(eq(abCardapioMatrizItensTable.tenantId, tenantId), eq(abCardapioMatrizItensTable.matrizId, matriz.id)));
      const [criado] = await tx.insert(abCardapioMatrizItensTable).values({
        tenantId,
        matrizId: matriz.id,
        secao: parsed.data.secao,
        posicao: parsed.data.posicao ?? null,
        tipo: parsed.data.tipo,
        diaSemana: parsed.data.diaSemana ?? null,
        item: parsed.data.item,
        fichaId: parsed.data.fichaId ?? null,
        ordem: Number(max?.ordem ?? -1) + 1,
      }).returning();
      return criado;
    });
    if (!item) return res.status(404).json({ error: "Matriz não encontrada" });
    return res.status(201).json({ item });
  } catch (erro) {
    console.error("[ab-matriz] adicionar item", erro);
    return res.status(500).json({ error: "Não foi possível adicionar o item" });
  }
});

// DELETE /tenants/:tenantId/ab/cardapios/matrizes/:id/itens/:itemId
router.delete("/tenants/:tenantId/ab/cardapios/matrizes/:id/itens/:itemId", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success || !z.string().uuid().safeParse(req.params.itemId).success) {
    return res.status(422).json({ error: "Matriz ou item inválido" });
  }
  try {
    const apagado = await withTenantTx(tenantId, async (tx) => {
      const [item] = await tx.delete(abCardapioMatrizItensTable)
        .where(and(
          eq(abCardapioMatrizItensTable.tenantId, tenantId),
          eq(abCardapioMatrizItensTable.id, String(req.params.itemId)),
          eq(abCardapioMatrizItensTable.matrizId, String(req.params.id)),
        )).returning({ id: abCardapioMatrizItensTable.id });
      return item?.id ?? null;
    });
    if (!apagado) return res.status(404).json({ error: "Item não encontrado" });
    return res.status(204).send();
  } catch (erro) {
    console.error("[ab-matriz] remover item", erro);
    return res.status(500).json({ error: "Não foi possível remover o item" });
  }
});

// POST /tenants/:tenantId/ab/cardapios/matrizes/:id/gerar-cardapio
router.post("/tenants/:tenantId/ab/cardapios/matrizes/:id/gerar-cardapio", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Matriz inválida" });
  const parsed = corpoGeracao.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Data inválida", fields: camposInvalidos(parsed.error) });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const matriz = await detalheMatriz(tx, tenantId, String(req.params.id));
      if (!matriz) return { erro: "nao_encontrada" as const };
      if (!matriz.finalidadeConfirmada || matriz.servico === "outro") return { erro: "finalidade_pendente" as const };

      // getUTCDay(): 0=domingo..6=sábado → ISO 1..7.
      const diaSemana = new Date(`${parsed.data.data}T12:00:00Z`).getUTCDay() || 7;
      const doDia = matriz.itens.filter(
        (item: any) => item.diaSemana === diaSemana && item.fichaId,
      );
      const vinculados = new Map<string, any>();
      for (const item of doDia) {
        if (!vinculados.has(item.fichaId)) vinculados.set(item.fichaId, item);
      }
      const compradosDoDia = matriz.itens.filter((item: any) => item.diaSemana === diaSemana && item.comprado);
      if (vinculados.size === 0) {
        return {
          erro: "sem_fichas" as const,
          comprados: compradosDoDia.length,
          pendentes: matriz.itens
            .filter((item: any) => item.diaSemana === diaSemana && !item.comprado)
            .map((item: any) => ({ item: item.item, secao: item.secao, motivo: "Sem ficha técnica vinculada" })),
        };
      }

      const fichas = await tx
        .select({ id: abFichasTecnicasTable.id, nome: abFichasTecnicasTable.nome, status: abFichasTecnicasTable.status })
        .from(abFichasTecnicasTable)
        .where(and(
          eq(abFichasTecnicasTable.tenantId, tenantId),
          inArray(abFichasTecnicasTable.id, [...vinculados.keys()]),
        ));
      const fichaPorId = new Map(fichas.map((ficha) => [ficha.id, ficha]));

      const nome = matriz.nome;
      const [existente] = await tx
        .select({ id: abCardapiosTable.id })
        .from(abCardapiosTable)
        .where(and(
          eq(abCardapiosTable.tenantId, tenantId),
          eq(abCardapiosTable.data, parsed.data.data),
          eq(abCardapiosTable.servico, matriz.servico),
          eq(abCardapiosTable.nome, nome),
        ));
      if (existente) return { erro: "cardapio_existente" as const, cardapioId: existente.id };

      const [cardapio] = await tx
        .insert(abCardapiosTable)
        .values({
          id: crypto.randomUUID(),
          tenantId,
          nome,
          data: parsed.data.data,
          servico: matriz.servico,
          status: "rascunho",
          versao: 1,
          observacao: `Gerado da matriz ${matriz.nome} (${matriz.itens.length} itens no documento).`,
          createdBy: req.user!.sub,
        })
        .returning();

      const itens = [...vinculados.values()].map((item, indice) => {
        const ficha = fichaPorId.get(item.fichaId)!;
        const proteina = item.secao === "churrasco" || /gado|carne|frango|peixe|suíno|cordeiro/i.test(item.tipo);
        return {
          id: crypto.randomUUID(),
          tenantId,
          cardapioId: cardapio!.id,
          fichaId: ficha.id,
          fichaNome: ficha.nome,
          categoria: proteina ? "proteina" : "outro",
          posicao: item.posicao,
          ordem: indice,
        };
      });
      await tx.insert(abCardapioItensTable).values(itens);

      return {
        cardapioId: cardapio!.id,
        servico: matriz.servico,
        data: parsed.data.data,
        criados: itens.length,
        comprados: compradosDoDia.length,
        pendentes: matriz.itens
          .filter((item: any) => item.diaSemana === diaSemana && !item.fichaId && !item.comprado)
          .map((item: any) => ({ item: item.item, secao: item.secao, motivo: "Sem ficha técnica vinculada" })),
      };
    });

    if ("erro" in resultado) {
      if (resultado.erro === "nao_encontrada") return res.status(404).json({ error: "Matriz não encontrada" });
      if (resultado.erro === "finalidade_pendente") {
        return res.status(422).json({ error: "Confirme o serviço da matriz antes de gerar cardápio." });
      }
      if (resultado.erro === "cardapio_existente") {
        return res.status(409).json({ error: "Já existe cardápio com este nome/data/serviço", cardapioId: resultado.cardapioId });
      }
      return res.status(422).json({
        error: "Nenhum item do dia tem ficha de produção vinculada. Itens comprados de fornecedor não geram cardápio — vincule a ficha dos pratos produzidos.",
        pendentes: resultado.pendentes,
        comprados: resultado.comprados,
      });
    }
    return res.status(201).json(resultado);
  } catch (erro) {
    console.error("[ab-matriz] gerar", erro);
    return res.status(500).json({ error: "Não foi possível gerar o cardápio" });
  }
});


// POST /tenants/:tenantId/ab/cardapios/matrizes/:id/gerar-periodo
// O cardápio é SEMANAL e repete: gera uma ocorrência por dia do período,
// usando os itens do dia da semana correspondente na matriz.
router.post("/tenants/:tenantId/ab/cardapios/matrizes/:id/gerar-periodo", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Matriz inválida" });
  const parsed = z.object({
    atualizarSerie:z.boolean().optional(),
    diasSemana: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(),
    dataInicio: z.iso.date(),
    dataFim: z.iso.date(),
    sobrescrever: z.boolean().optional().default(false),
  }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Período inválido", fields: camposInvalidos(parsed.error) });
  if (parsed.data.dataFim < parsed.data.dataInicio) return res.status(422).json({ error: "Data final menor que a inicial" });

  const hoje = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
  if(parsed.data.atualizarSerie && !parsed.data.diasSemana)return res.status(422).json({error:"Selecione os dias da série."});
  if(parsed.data.diasSemana && (parsed.data.dataInicio<hoje || parsed.data.sobrescrever))
    return res.status(422).json({error:"Use datas atuais ou futuras, sem sobrescrever."});
  const dias: string[] = [];
  const cursor = new Date(`${parsed.data.dataInicio}T12:00:00Z`);
  const limite = new Date(`${parsed.data.dataFim}T12:00:00Z`);
  while (cursor <= limite && dias.length < 63) {
    dias.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  if (dias.length === 0 || dias.length > 62) return res.status(422).json({ error: "Período máximo de 62 dias." });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${tenantId+":ab:gerar-periodo"},0))`);
      const matriz = await detalheMatriz(tx, tenantId, String(req.params.id));
      if (!matriz) return { erro: "nao_encontrada" as const };
      if ((parsed.data.diasSemana && matriz.status!=="confirmada") || !matriz.finalidadeConfirmada || matriz.servico === "outro") return { erro: "finalidade_pendente" as const };

      const fichas = await tx
        .select({ id: abFichasTecnicasTable.id, nome: abFichasTecnicasTable.nome })
        .from(abFichasTecnicasTable)
        .where(eq(abFichasTecnicasTable.tenantId, tenantId));
      const fichaPorId = new Map(fichas.map((ficha) => [ficha.id, ficha]));

      let criados = 0;
      let pulados = 0;
      let totalGramas = 0;
      let comprados = 0;
      const criadas: string[] = [];
      const ignoradas: string[] = [];
      const avisosQuantitativo: string[] = [];

      for (const data of dias) {
        const diaSemana = new Date(`${data}T12:00:00Z`).getUTCDay() || 7;
        if(parsed.data.diasSemana && !parsed.data.diasSemana.includes(diaSemana))continue;
        if(parsed.data.diasSemana){
          const contexto=await carregarContextoDia(tx,tenantId,matriz,data);
          if(contexto.avisos.length){
            pulados++; ignoradas.push(data+": "+contexto.avisos.join(" ")); continue;
          }
        }
        const compradosDoDia = matriz.itens.filter(
          (item: any) => item.ativo !== false && (item.diaSemana === diaSemana || item.diaSemana===null) && item.comprado,
        );
        comprados += compradosDoDia.length;
        const porFicha = new Map<string, any>();
        for (const item of matriz.itens) {
          if (item.ativo !== false && (item.diaSemana === diaSemana || item.diaSemana===null) && item.fichaId && fichaPorId.has(item.fichaId) && !porFicha.has(item.fichaId)) porFicha.set(item.fichaId, item);
        }
        if (porFicha.size === 0) {
          pulados += 1;
          ignoradas.push(`${data}: sem ficha de produção vinculada${compradosDoDia.length ? ` (${compradosDoDia.length} comprado(s) de fornecedor)` : ""}`);
          continue;
        }

        const c=abCardapiosTable;
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${"producao:"+tenantId+":"+data+":"+matriz.servico},0))`);
        const encontrados=await tx.select().from(c).where(and(eq(c.tenantId,tenantId),eq(c.data,data),eq(c.servico,matriz.servico),
          parsed.data.diasSemana?sql`(${c.ativo} OR ${c.nome}=${matriz.nome})`:eq(c.nome,matriz.nome))).for("update");
        const existente=encontrados[0];
        if(existente){
          const atualiza=parsed.data.atualizarSerie && podeAtualizarSerie(encontrados,matriz.id,data,hoje);
          const legado=parsed.data.sobrescrever && data>=hoje && ["rascunho","em_revisao"].includes(existente.status);
          if(!atualiza&&!legado){pulados++;ignoradas.push(data+": cardápio protegido ou já existente.");continue;}
          const o=abProducaoOrdensTable,r=abRequisicoesTable;
          const [ordem]=await tx.select({id:o.id}).from(o).where(and(eq(o.tenantId,tenantId),eq(o.data,data),eq(o.servico,matriz.servico))).limit(1);
          const [pedido]=await tx.select({id:r.id}).from(r).where(and(eq(r.tenantId,tenantId),eq(r.dataServico,data),eq(r.servicoDestino,matriz.servico))).limit(1);
          if(ordem||pedido){pulados++;ignoradas.push(data+": já possui ordem ou requisição.");continue;}
          await tx.update(c).set({ativo:false,status:"cancelado",nome:"Arquivado · "+existente.id,matrizSerieId:null})
            .where(and(eq(c.tenantId,tenantId),eq(c.id,existente.id)));
        }

        const [cardapio] = await tx.insert(abCardapiosTable).values({
          id: crypto.randomUUID(),
          tenantId,
          nome: matriz.nome,
          data,
          servico: matriz.servico,
          status: "rascunho",
          versao: (existente?.versao??0)+1,
          matrizSerieId:matriz.id,
          observacao: `Gerado da matriz semanal ${matriz.nome} (${data}).`,
          createdBy: req.user!.sub,
        }).returning();

        const itens = [...porFicha.values()].map((item, indice) => {
          const ficha = fichaPorId.get(item.fichaId)!;
          const proteina = item.secao === "churrasco" || /gado|carne|frango|peixe|suíno|cordeiro/i.test(item.tipo);
          return {
            id: crypto.randomUUID(),
            tenantId,
            cardapioId: cardapio!.id,
            fichaId: ficha.id,
            fichaNome: ficha.nome,
            porcoesPorPax: item.medida === "porcao" && Number(item.quantidadePorPax) >= 0.001
              ? Number(item.quantidadePorPax).toFixed(3) : "1",
            categoria: proteina ? "proteina" : "outro",
            posicao: item.posicao,
            ordem: indice,
          };
        });
        await tx.insert(abCardapioItensTable).values(itens);
        // Congela o quantitativo do dia junto com o cardápio gerado.
        const quantitativo = await gravarQuantitativo(tx, tenantId, matriz, data, req.user!.sub);
        criados += 1;
        criadas.push(data);
        totalGramas = Math.round((totalGramas + quantitativo.totais.gramas) * 1000) / 1000;
        avisosQuantitativo.push(...quantitativo.avisos.map((aviso) => `${data}: ${aviso}`));
      }

      return {
        criados,
        pulados,
        criadas,
        comprados,
        ignoradas: ignoradas.slice(0, 15),
        servico: matriz.servico,
        totalGramas,
        avisosQuantitativo: [...new Set(avisosQuantitativo)].slice(0, 15),
      };
    });

    if ("erro" in resultado) {
      if (resultado.erro === "nao_encontrada") return res.status(404).json({ error: "Matriz não encontrada" });
      return res.status(422).json({ error: "Confirme o serviço da matriz antes de gerar os cardápios." });
    }
    return res.status(201).json(resultado);
  } catch (erro) {
    console.error("[ab-matriz] gerar-periodo", erro);
    return res.status(500).json({ error: "Não foi possível gerar os cardápios do período" });
  }
});


// GET /tenants/:tenantId/ab/cardapios/matrizes/:id/quantitativo?data=YYYY-MM-DD
// Quantitativo do dia calculado na hora (não grava): é o que o operador vê
// enquanto ajusta o percentual do modelo.
router.get("/tenants/:tenantId/ab/cardapios/matrizes/:id/quantitativo", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Matriz inválida" });
  const data = z.iso.date().safeParse(req.query.data);
  if (!data.success) return res.status(422).json({ error: "Informe a data (AAAA-MM-DD)" });
  try {
    const resposta = await withTenantTx(tenantId, async (tx) => {
      const matriz = await detalheMatriz(tx, tenantId, String(req.params.id));
      if (!matriz) return null;
      const { contexto, resultado } = await calcularDia(tx, tenantId, matriz, data.data);

      const [snapshots, sobras] = await Promise.all([
        tx.select({
          id: abCardapioQuantitativosTable.id,
          geradoEm: abCardapioQuantitativosTable.geradoEm,
        })
          .from(abCardapioQuantitativosTable)
          .where(and(
            eq(abCardapioQuantitativosTable.tenantId, tenantId),
            eq(abCardapioQuantitativosTable.matrizId, matriz.id),
            eq(abCardapioQuantitativosTable.data, data.data),
          ))
          .limit(1),
        tx.select({
          matrizItemId: abSobrasTable.matrizItemId,
          pesoKg: abSobrasTable.pesoKg,
        })
          .from(abSobrasTable)
          .where(and(
            eq(abSobrasTable.tenantId, tenantId),
            eq(abSobrasTable.matrizId, matriz.id),
            eq(abSobrasTable.data, data.data),
          )),
      ]);

      const modelosPorId = new Map<string, { fichaId: string | null; comprado: boolean; insumoId: string | null }>(
        matriz.itens.map((item: { id: string; fichaId: string | null; comprado: boolean; insumoId: string | null }) => [item.id, item]),
      );
      const fichaIds = [...new Set([...modelosPorId.values()].flatMap((item) => item.fichaId ? [item.fichaId] : []))];
      const [fichas, ingredientes] = fichaIds.length ? await Promise.all([
        tx.select().from(abFichasTecnicasTable).where(and(eq(abFichasTecnicasTable.tenantId, tenantId), inArray(abFichasTecnicasTable.id, fichaIds))),
        tx.select().from(abFichaInsumosTable).where(and(eq(abFichaInsumosTable.tenantId, tenantId), inArray(abFichaInsumosTable.fichaId, fichaIds))),
      ]) : [[], []];
      const ids = [...new Set([
        ...[...modelosPorId.values()].flatMap((item) => item.insumoId ? [item.insumoId] : []),
        ...ingredientes.flatMap((item) => item.insumoId ? [item.insumoId] : []),
      ])];
      const insumos = ids.length ? await tx.select({ id: insumosTable.id, unidade: insumosTable.unidade, preco: insumosTable.precoUnitario })
        .from(insumosTable).where(and(eq(insumosTable.tenantId, tenantId), inArray(insumosTable.id, ids))) : [];
      const precos = new Map(insumos.map((item) => [item.id, item]));
      const itensComCusto = resultado.itens.map((linha) => {
        const modelo = modelosPorId.get(linha.matrizItemId);
        const origem = modelo?.comprado ? "comprado" : "producao";
        const pendente = (motivo: string) => ({ ...linha, fichaId: modelo?.fichaId ?? null, origem, custo: null, motivoCusto: motivo });
        if (linha.pendencias.length || !Number.isFinite(linha.quantidade) || linha.quantidade <= 0) return pendente("Quantidade pendente de conferência");
        if (modelo?.comprado) {
          const insumo = modelo.insumoId ? precos.get(modelo.insumoId) : undefined;
          const apurado = custoDoComprado({ quantidade: linha.quantidade, medida: linha.medida, unidadeInsumo: insumo?.unidade, precoUnitario: insumo?.preco == null ? null : Number(insumo.preco) });
          return { ...linha, fichaId: null, origem, custo: apurado.custo, motivoCusto: apurado.motivo };
        }
        const ficha = fichas.find((item) => item.id === modelo?.fichaId);
        if (!ficha || !ficha.ativo || ficha.status !== "validada") return pendente("Ficha técnica pendente de validação");
        const pesoPorcao = Number(ficha.pesoPorcaoG) || Number(ficha.pesoFinalG) / Number(ficha.rendimentoPorcoes);
        const pesoG = quantidadeNaUnidadeDoInsumo(linha.quantidade, linha.medida, "g");
        const porcoes = pesoG !== null && pesoPorcao > 0 ? pesoG / pesoPorcao
          : linha.medida === "porcao" || linha.medida === "unidade" || linha.medida === "fatia" ? linha.quantidade
          : linha.medida === "inteira" ? linha.quantidade * Number(ficha.rendimentoPorcoes) : null;
        if (porcoes === null || !Number.isFinite(porcoes) || porcoes <= 0) return pendente("Rendimento ou peso por porção não informado");
        const itensFicha = ingredientes.filter((item) => item.fichaId === ficha.id);
        if (!itensFicha.length) return pendente("Ficha sem ingredientes");
        let custo = 0;
        for (const ingrediente of itensFicha) {
          const insumo = ingrediente.insumoId ? precos.get(ingrediente.insumoId) : undefined;
          const apurado = custoDoComprado({
            quantidade: Number(ingrediente.quantidadePorPorcao) * Number(ingrediente.fatorCorrecao || 1) * porcoes,
            medida: ingrediente.unidadeBase, unidadeInsumo: insumo?.unidade, precoUnitario: insumo?.preco == null ? null : Number(insumo.preco),
          });
          if (apurado.custo === null) return pendente("Ingrediente sem preço ou unidade compatível");
          custo += apurado.custo;
        }
        return { ...linha, fichaId: ficha.id, origem, custo: Math.round(custo * 100) / 100, motivoCusto: null };
      });
      const sobraPorItem: Record<string, number> = {};
      for (const sobra of sobras) {
        if (!sobra.matrizItemId) continue;
        sobraPorItem[sobra.matrizItemId] = Math.round(((sobraPorItem[sobra.matrizItemId] ?? 0) + Number(sobra.pesoKg)) * 1000) / 1000;
      }

      return {
        data: data.data,
        servico: matriz.servico,
        diaSemana: contexto.diaSemana,
        pax: { hospedes: contexto.paxHospedes, refeitorio: contexto.paxRefeitorio },
        gramaturas: contexto.gramaturas,
        itens: itensComCusto,
        custoTotal: itensComCusto.some((item) => item.custo !== null) ? Math.round(itensComCusto.reduce((soma, item) => soma + (item.custo ?? 0), 0) * 100) / 100 : null,
        custoParcial: itensComCusto.some((item) => item.custo === null),
        grupos: resultado.grupos,
        totais: resultado.totais,
        avisos: [...contexto.avisos, ...resultado.avisos],
        snapshot: snapshots[0] ? { geradoEm: snapshots[0].geradoEm } : null,
        sobras: sobraPorItem,
      };
    });
    return resposta ? res.json(resposta) : res.status(404).json({ error: "Matriz não encontrada" });
  } catch (erro) {
    console.error("[ab-matriz] quantitativo", erro);
    return res.status(500).json({ error: "Não foi possível calcular o quantitativo" });
  }
});

// GET /tenants/:tenantId/ab/cardapios/matrizes/:id/sugestoes
// Cruza o quantitativo congelado com a sobra pesada por prato e propõe ajuste
// de percentual. A proposta NUNCA é aplicada aqui — ver POST .../aplicar.
router.get("/tenants/:tenantId/ab/cardapios/matrizes/:id/sugestoes", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Matriz inválida" });
  const janela = z.coerce.number().int().min(7).max(180).default(60).safeParse(req.query.dias ?? req.query.janela);
  if (!janela.success) return res.status(422).json({ error: "Janela inválida" });
  try {
    const resposta = await withTenantTx(tenantId, async (tx) => {
      const matriz = await detalheMatriz(tx, tenantId, String(req.params.id));
      if (!matriz) return null;

      const limite = new Date();
      limite.setUTCDate(limite.getUTCDate() - janela.data);
      const inicio = limite.toISOString().slice(0, 10);

      const [quantitativos, sobras, ocupacoes, parametros] = await Promise.all([
        tx.select({
          matrizItemId: abCardapioQuantitativosTable.matrizItemId,
          data: abCardapioQuantitativosTable.data,
          quantidadeG: abCardapioQuantitativosTable.quantidadeG,
          paxEquivalente: abCardapioQuantitativosTable.paxEquivalente,
          gramaturaG: abCardapioQuantitativosTable.gramaturaG,
        })
          .from(abCardapioQuantitativosTable)
          .where(and(
            eq(abCardapioQuantitativosTable.tenantId, tenantId),
            eq(abCardapioQuantitativosTable.matrizId, matriz.id),
            gte(abCardapioQuantitativosTable.data, inicio),
          ))
          .orderBy(desc(abCardapioQuantitativosTable.data)),
        tx.select({
          matrizItemId: abSobrasTable.matrizItemId,
          data: abSobrasTable.data,
          pesoKg: abSobrasTable.pesoKg,
        })
          .from(abSobrasTable)
          .where(and(
            eq(abSobrasTable.tenantId, tenantId),
            eq(abSobrasTable.matrizId, matriz.id),
            // Só sobra de linha fala do percentual. Erro de produção e
            // validade vencida não dizem que a porção estava grande.
            eq(abSobrasTable.motivo, "sobra_buffet"),
            gte(abSobrasTable.data, inicio),
          )),
        tx.select().from(abOcupacaoDiariaTable).where(and(
          eq(abOcupacaoDiariaTable.tenantId, tenantId),
          gte(abOcupacaoDiariaTable.data, inicio),
        )),
        tx.select({ chave: abParametrosTable.chave, servico: abParametrosTable.servico, valor: abParametrosTable.valor })
          .from(abParametrosTable)
          .where(eq(abParametrosTable.tenantId, tenantId)),
      ]);

      const config = consolidarConfiguracao(parametros);
      const equivalencia = percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil", matriz.servico));
      const ocupacaoPorData = new Map(ocupacoes.map((item) => [item.data, item]));

      // Pax REALIZADO por data: sem adesão e sem margem — é o que diferencia
      // "o percentual está errado" de "a previsão estava errada".
      const paxRealPorData = new Map<string, number>();
      for (const ocupacao of ocupacoes) {
        const entrada = entradaDemandaDoServico(ocupacao, matriz.servico);
        if (!entrada) continue;
        const demanda = calcularDemandaServico(entrada, {
          servico: matriz.servico,
          adesao: 1,
          equivalenciaInfantil: equivalencia,
          equivalenciaInfantil06: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil_0_6", matriz.servico)),
          equivalenciaInfantil712: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil_7_12", matriz.servico)),
          margemSeguranca: 0,
        });
        paxRealPorData.set(ocupacao.data, Math.max(demanda.adultosEquivalentes, 0));
      }

      const sobraPorItemData = new Map<string, number>();
      for (const sobra of sobras) {
        if (!sobra.matrizItemId) continue;
        const chave = `${sobra.matrizItemId}|${sobra.data}`;
        sobraPorItemData.set(chave, (sobraPorItemData.get(chave) ?? 0) + Number(sobra.pesoKg));
      }

      const sugestoes = [];
      for (const item of matriz.itens) {
        // Comprado não é rateado por gramatura: sobra de item comprado não
        // ajusta percentual de produção.
        if (item.comprado) continue;
        const porcentagem = item.porcentagem === null ? null : Number(item.porcentagem);
        if (porcentagem === null) continue;
        const doItem = quantitativos.filter((linha) => linha.matrizItemId === item.id);
        if (doItem.length === 0) {
          const grupo = grupoDoItem({
            secao: item.secao,
            posicao: item.posicao,
            tipo: item.tipo,
            quantidadePorPax: item.quantidadePorPax === null ? null : Number(item.quantidadePorPax),
          });
          sugestoes.push({
            matrizItemId: item.id,
            item: item.item,
            secao: item.secao,
            posicao: item.posicao,
            diaSemana: item.diaSemana,
            ...sugerirPercentual({
              ocorrencias: [],
              porcentagemAtual: porcentagem,
              gramaturaG: gramaturaDoGrupo(grupo, gramaturasDosParametros(config, matriz.servico)),
            }),
          });
          continue;
        }
        const ocorrencias: OcorrenciaSobra[] = doItem
          // Só dias que já passaram têm sobra pesada.
          .filter((linha) => sobraPorItemData.has(`${item.id}|${linha.data}`))
          .map((linha) => ({
            data: linha.data,
            paxReal: paxRealPorData.get(linha.data) ?? 0,
            produzidoG: Number(linha.quantidadeG),
            sobraKg: sobraPorItemData.get(`${item.id}|${linha.data}`) ?? 0,
          }));
        sugestoes.push({
          matrizItemId: item.id,
          item: item.item,
          secao: item.secao,
          posicao: item.posicao,
          diaSemana: item.diaSemana,
          ...sugerirPercentual({
            ocorrencias,
            porcentagemAtual: porcentagem,
            gramaturaG: doItem[0]!.gramaturaG === null ? null : Number(doItem[0]!.gramaturaG),
          }),
        });
      }

      return {
        janelaDias: janela.data,
        inicio,
        sugestoes: sugestoes.filter((sugestao) => sugestao.status !== "estavel"),
        estaveis: sugestoes.filter((sugestao) => sugestao.status === "estavel").length,
        semDados: sugestoes.filter((sugestao) => sugestao.status === "dados_insuficientes").length,
      };
    });
    return resposta ? res.json(resposta) : res.status(404).json({ error: "Matriz não encontrada" });
  } catch (erro) {
    console.error("[ab-matriz] sugestoes", erro);
    return res.status(500).json({ error: "Não foi possível calcular as sugestões" });
  }
});

// POST /tenants/:tenantId/ab/cardapios/matrizes/:id/sugestoes/aplicar
// Aplica os percentuais aprovados pelo operador. É o único caminho que muda o
// modelo a partir da sobra — a IA sugere, quem decide é gente.
router.post("/tenants/:tenantId/ab/cardapios/matrizes/:id/sugestoes/aplicar", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Matriz inválida" });
  const parsed = corpoAplicarSugestoes.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Ajuste inválido", fields: camposInvalidos(parsed.error) });
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      if (parsed.data.normalizar) {
        await tx.execute(sql`select id from ab_cardapio_matriz_itens where tenant_id=${tenantId}
          and matriz_id=${String(req.params.id)} order by id for update`);
      }
      const matriz = await detalheMatriz(tx, tenantId, String(req.params.id));
      if (!matriz) return { erro: "nao_encontrada" as const };
      const ids = new Set(matriz.itens.map((item: any) => item.id));
      const fora = parsed.data.itens.filter((item) => !ids.has(item.matrizItemId));
      if (fora.length > 0) return { erro: "item_de_outra_matriz" as const };

      // Agrupa por (seção, dia, grupo): percentual só faz sentido dentro do
      // grupo que divide a mesma gramatura.
      const grupos = new Map<string, { rotulo: string; itens: any[] }>();
      for (const item of matriz.itens) {
        if (item.comprado || item.ativo===false || item.quantidadePorPax!=null) continue;
        const grupo = grupoDoItem({
          secao: item.secao,
          posicao: item.posicao,
          tipo: item.tipo, item:item.item,
          quantidadePorPax: item.quantidadePorPax === null ? null : Number(item.quantidadePorPax),
        });
        const chave = `${item.secao}|${item.diaSemana ?? "todos"}|${grupo}`;
        const atual = grupos.get(chave) ?? { rotulo: ROTULO_GRUPO[grupo] ?? grupo, itens: [] };
        atual.itens.push(item);
        grupos.set(chave, atual);
      }

      const solicitadosPorId = new Map(parsed.data.itens.map((item) => [item.matrizItemId, item]));
      if (parsed.data.normalizar) {
        // Só ajustar o conjunto completo que o gestor viu, sem tocar outros dias.
        const conjunto = [...grupos.values()].find(g=>g.itens.some(i=>solicitadosPorId.has(i.id)));
        if (!conjunto || conjunto.itens.length!==solicitadosPorId.size ||
            conjunto.itens.some(i=>i.porcentagem==null || Number(i.porcentagem)!==solicitadosPorId.get(i.id)?.porcentagem) ||
            !conjunto.itens.some(i=>Number(i.porcentagem)>0)) return {erro:"revisar" as const};
      }
      const avisos: string[] = [];
      const alteracoes = new Map<string, number>();
      let ajustados = 0;

      for (const { rotulo, itens } of grupos.values()) {
        const solicitados = itens
          .filter((item) => solicitadosPorId.has(item.id))
          .map((item) => ({ id: item.id, porcentagem: solicitadosPorId.get(item.id)!.porcentagem }));
        if (solicitados.length === 0) continue;

        const irmaos = itens
          .filter((item) => !solicitadosPorId.has(item.id) && item.porcentagem !== null)
          .map((item) => ({ id: item.id, porcentagem: Number(item.porcentagem) }));

        const resultado = parsed.data.normalizar
          ? redistribuirGrupo({solicitados:[],irmaos:solicitados})
          : redistribuirGrupo({ solicitados, irmaos });
        for (const item of [...resultado.solicitados, ...resultado.irmaos]) {
          alteracoes.set(item.id, item.porcentagem);
        }
        ajustados += resultado.irmaos.length;
        for (const aviso of resultado.avisos) avisos.push(`${rotulo}: ${aviso}`);
      }

      for (const [id, porcentagem] of alteracoes) {
        await tx
          .update(abCardapioMatrizItensTable)
          .set({ porcentagem: String(porcentagem), quantidadePorPax: null, updatedAt: new Date() })
          .where(and(
            eq(abCardapioMatrizItensTable.tenantId, tenantId),
            eq(abCardapioMatrizItensTable.matrizId, matriz.id),
            eq(abCardapioMatrizItensTable.id, id),
          ));
      }

      return {
        matriz: await detalheMatriz(tx, tenantId, matriz.id),
        aplicados: parsed.data.itens.length,
        // Quantos irmãos absorveram a diferença para o grupo continuar em 100%.
        ajustados,
        avisos,
      };
    });
    if ("erro" in resultado) {
      if(resultado.erro==="revisar")return res.status(409).json({error:"Confira o grupo completo, a seção e os dias de recorrência. Recarregue os percentuais antes de redistribuir."});
      return resultado.erro === "nao_encontrada"
        ? res.status(404).json({ error: "Matriz não encontrada" })
        : res.status(422).json({ error: "Item não pertence a esta matriz" });
    }
    return res.json(resultado);
  } catch (erro) {
    console.error("[ab-matriz] aplicar sugestoes", erro);
    return res.status(500).json({ error: "Não foi possível aplicar os percentuais" });
  }
});

// POST /tenants/:tenantId/ab/cardapios/matrizes/:id/duplicar
// Cria um modelo NOVO a partir de um existente — "semana verão" a partir de
// "semana inverno", ou o mesmo cardápio no jantar. A cópia é independente:
// editar uma não altera a outra, e o serviço pode ser o mesmo da original.
router.post("/tenants/:tenantId/ab/cardapios/matrizes/:id/duplicar", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Matriz inválida" });
  const parsed = z.object({
    nome: z.string().trim().min(1).max(120),
    // Opcional: sem serviço, a cópia herda o da original.
    servico: z.enum(SERVICOS.filter((servico) => servico !== "outro") as [string, ...string[]]).optional(),
  }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Duplicação inválida", fields: camposInvalidos(parsed.error) });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const matriz = await detalheMatriz(tx, tenantId, String(req.params.id));
      if (!matriz) return { erro: "nao_encontrada" as const };
      const [existente] = await tx.select({ id: abCardapioMatrizesTable.id }).from(abCardapioMatrizesTable).where(and(
        eq(abCardapioMatrizesTable.tenantId, tenantId),
        eq(abCardapioMatrizesTable.nome, parsed.data.nome),
      ));
      if (existente) return { erro: "nome_existente" as const };

      const servico = parsed.data.servico ?? matriz.servico;
      if (servico === "outro") return { erro: "servico_pendente" as const };

      const novoId = crypto.randomUUID();
      const [criada] = await tx.insert(abCardapioMatrizesTable).values({
        id: novoId,
        tenantId,
        nome: parsed.data.nome,
        origem: "outra_origem",
        origemNomeArquivo: `duplicada de ${matriz.nome}`,
        origemHash: hashDocumento(`${matriz.origemHash}|${servico}|${novoId}`),
        servico,
        finalidadeConfirmada: true,
        status: "confirmada",
        versao: 1,
        observacao: `Duplicada de "${matriz.nome}" (${matriz.itens.length} itens). Revise antes de usar.`,
        createdBy: req.user!.sub,
        confirmadoPor: req.user!.sub,
        confirmadoEm: new Date(),
      }).returning();

      await tx.insert(abCardapioMatrizItensTable).values(
        matriz.itens.map((item: any) => ({
          id: crypto.randomUUID(),
          tenantId,
          matrizId: criada!.id,
          secao: item.secao,
          posicao: item.posicao,
          tipo: item.tipo,
          diaSemana: item.diaSemana,
          item: item.item,
          destinoSobra: item.destinoSobra,
          fichaId: item.fichaId,
          // O modelo novo nasce com o mesmo quantitativo do original; a partir
          // daqui os dois divergem sem se atrapalhar.
          porcentagem: item.porcentagem,
          quantidadePorPax: item.quantidadePorPax,
          medida: item.medida,
          diasProducao: item.diasProducao,
          ativo: item.ativo,
          ordem: item.ordem,
        })),
      );

      return { matriz: await detalheMatriz(tx, tenantId, criada!.id) };
    });

    if ("erro" in resultado) {
      if (resultado.erro === "nao_encontrada") return res.status(404).json({ error: "Matriz não encontrada" });
      if (resultado.erro === "servico_pendente") {
        return res.status(422).json({ error: "Confirme o serviço da matriz original antes de duplicar." });
      }
      return res.status(409).json({ error: "Já existe uma matriz com esse nome." });
    }
    return res.status(201).json(resultado);
  } catch (erro) {
    console.error("[ab-matriz] duplicar", erro);
    return res.status(500).json({ error: "Não foi possível duplicar a matriz" });
  }
});

export default router;


// Quantidades por adulto equivalente. Nulo indica ausência de parâmetro.
const referenciaCafe = [
  {"grupo":"Estufa","nome":"Pão de queijo (duas formas)","fator":0.6,"unidade":"unidade"},
  {"grupo":"Estufa","nome":"Chipa","fator":0.2,"unidade":"unidade"},
  {"grupo":"Estufa","nome":"Coxinha","fator":0.2,"unidade":"unidade"},
  {"grupo":"Estufa","nome":"Mini Enroladinho de salsicha frito","fator":0.2,"unidade":"unidade"},
  {"grupo":"Estufa","nome":"Bolinha de queijo","fator":0.2,"unidade":"unidade"},
  {"grupo":"Estufa","nome":"Mini pastel frito variar sabor","fator":0.2,"unidade":"unidade"},
  {"grupo":"Estufa","nome":"Risoles de frango meia lua ou medalhão de presunto e queijo","fator":0.2,"unidade":"unidade"},
  {"grupo":"Estufa","nome":"Travesseirinho ou croquete (o compridinho)","fator":0.2,"unidade":"unidade"},
  {"grupo":"Estufa","nome":"Rodada de pão de queijo","fator":0.4,"unidade":"unidade"},
  {"grupo":"Mesa de salgados","nome":"Enroladinho de salsicha assado (santa salete)","fator":0.15,"unidade":"unidade"},
  {"grupo":"Mesa de salgados","nome":"Quiche","fator":0.15,"unidade":"unidade"},
  {"grupo":"Mesa de salgados","nome":"Croissant de frango","fator":0.15,"unidade":"unidade"},
  {"grupo":"Mesa de salgados","nome":"Sanduichão","fator":0.15,"unidade":"fatia"},
  {"grupo":"Mesa de salgados","nome":"Brusquetas de queijo e tomate","fator":0.15,"unidade":"unidade"},
  {"grupo":"Mesa de salgados","nome":"Barquete ou canudo - recheio em taça","fator":0.1,"unidade":"unidade"},
  {"grupo":"Mesa de salgados","nome":"Pizza","fator":0.02,"unidade":"inteira"},
  {"grupo":"Mesa de salgados","nome":"Torta fria","fator":0.01,"unidade":"inteira"},
  {"grupo":"Mesa de salgados","nome":"Polenta","fator":0.15,"unidade":"fatia"},
  {"grupo":"Mesa de salgados","nome":"Batata doce","fator":0.01,"unidade":"unidade"},
  {"grupo":"Réchaud","nome":"Ovos cozidos","fator":0.15,"unidade":"unidade"},
  {"grupo":"Réchaud","nome":"Ovos mexidos","fator":0.25,"unidade":"ovos"},
  {"grupo":"Réchaud","nome":"Molho de cachorro quente","fator":0.02,"unidade":"litro"},
  {"grupo":"Mesa de doces","nome":"Churros doce de leite","fator":0.3,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Mini croissant de chocolate ou goiabada","fator":0.18,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Grostoli","fator":0.15,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Nozinho","fator":0.15,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Quindim","fator":0.1,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Sonho","fator":0.15,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Nega maluca","fator":0.2,"unidade":"fatia"},
  {"grupo":"Mesa de doces","nome":"Panquecas","fator":0.15,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Mini pudim","fator":0.08,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Mini pudim de maria mole ou de leite ninho","fator":0.08,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Carolinas","fator":0.12,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Bombas","fator":0.12,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Docinho do céu","fator":0.08,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Bolo simples ( baunilha, limão, churros, amendoim, cenoura, formigueiro, fubá)","fator":0.13,"unidade":"fatia"},
  {"grupo":"Mesa de doces","nome":"Brownie","fator":0.17,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Tortinha de mousse","fator":0.1,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Torta de ricota","fator":0.15,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Profiterolis","fator":0.1,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Rocambole","fator":0.1,"unidade":"fatia"},
  {"grupo":"Mesa de doces","nome":"Bolo caramelado (abacaxi, laranja, banana)","fator":0.1,"unidade":"fatia"},
  {"grupo":"Mesa de doces","nome":"Aveia amanhecida","fator":0.05,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Waflle","fator":0.3,"unidade":"unidade"},
  {"grupo":"Mesa de doces","nome":"Palha italiana","fator":0.3,"unidade":"unidade"},
  {"grupo":"Mesa sem glúten","nome":"Bolo sem glutem","fator":0.05,"unidade":"fatia"},
  {"grupo":"Mesa sem glúten","nome":"Pao sem glutem","fator":0.05,"unidade":"fatia"},
  {"grupo":"Mesa sem glúten","nome":"Requeijao zero lactose","fator":null,"unidade":""},
  {"grupo":"Mesa sem glúten","nome":"Doce de leite zero lactose","fator":null,"unidade":""},
  {"grupo":"Mesa sem glúten","nome":"2 geleias diet","fator":null,"unidade":""},
  {"grupo":"Mesa sem glúten","nome":"Queijo zero lacotse","fator":0.05,"unidade":"fatia"},
  {"grupo":"Mesa sem glúten","nome":"3 tipos de bolachas zero lacote e sem glutem","fator":null,"unidade":""},
  {"grupo":"Mesa sem glúten","nome":"Leite em pó zero lactose","fator":null,"unidade":""},
  {"grupo":"Frutas","nome":"Prato de Frutas variadas (banana, maça, laranja)","fator":0.03,"unidade":"kg"},
  {"grupo":"Frutas","nome":"Banana com canela","fator":0.03,"unidade":"kg"},
  {"grupo":"Frutas","nome":"Melancia","fator":0.03,"unidade":"kg"},
  {"grupo":"Frutas","nome":"Mamão","fator":0.03,"unidade":"kg"},
  {"grupo":"Frutas","nome":"Melão","fator":0.03,"unidade":"kg"},
  {"grupo":"Frutas","nome":"Manga","fator":0.03,"unidade":"kg"},
  {"grupo":"Frutas","nome":"Abacaxi","fator":0.03,"unidade":"kg"},
  {"grupo":"Frios","nome":"Presunto","fator":0.01,"unidade":"kg"},
  {"grupo":"Frios","nome":"Lombo canadense","fator":0.003,"unidade":"kg"},
  {"grupo":"Frios","nome":"Peito de frango","fator":0.003,"unidade":"kg"},
  {"grupo":"Frios","nome":"Salamito","fator":0.004,"unidade":"kg"},
  {"grupo":"Frios","nome":"Salame","fator":0.004,"unidade":"kg"},
  {"grupo":"Frios","nome":"Queijo de porco ou morcilha","fator":0.001,"unidade":"kg"},
  {"grupo":"Frios","nome":"Queijo prato","fator":0.01,"unidade":"kg"},
  {"grupo":"Frios","nome":"Queijo muçarela","fator":0.01,"unidade":"kg"},
  {"grupo":"Frios","nome":"Queijo colonial","fator":0.007,"unidade":"kg"},
  {"grupo":"Frios","nome":"Ricota","fator":0.003,"unidade":"kg"},
  {"grupo":"Pães","nome":"Fatiado","fator":0.25,"unidade":"fatia"},
  {"grupo":"Pães","nome":"Integral fatiado","fator":0.2,"unidade":"fatia"},
  {"grupo":"Pães","nome":"Cuca","fator":0.08,"unidade":"fatia"},
  {"grupo":"Pães","nome":"12 grãos","fator":0.1,"unidade":"fatia"},
  {"grupo":"Pães","nome":"Caseiro","fator":0.1,"unidade":"fatia"},
  {"grupo":"Pães","nome":"Brioche","fator":0.1,"unidade":"fatia"},
  {"grupo":"Pães","nome":"Cacetinho","fator":0.7,"unidade":"unidade"},
  {"grupo":"Pães","nome":"Pão de cachorro quente","fator":0.3,"unidade":"unidade"},
  {"grupo":"Pães","nome":"Pao de milho","fator":0.08,"unidade":"fatia"},
  {"grupo":"Pães","nome":"Variações quando tiver: bisnaguinha, pão de hamburguer, pão de mandioca, pão de beterraba","fator":0.08,"unidade":"fatia"},
];
