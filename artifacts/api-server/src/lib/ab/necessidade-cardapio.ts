import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import {
  abBriffingPrevisoesTable,
  abCardapioItensTable,
  abCardapiosTable,
  abEstoqueInsumosTable,
  abFichaInsumosTable,
  abFichasTecnicasTable,
} from "@workspace/db";
import { withTenantTx } from "./escopo.js";

/**
 * Necessidade de compra a partir do cardápio do dia × previsão de público.
 *
 * Extraído da rota `/ab/planejamento/necessidades` para que a geração de ordem
 * de compra use exatamente o mesmo cálculo — antes o cálculo existia só como
 * GET e a compra nunca era criada a partir dele (achado 5.1 do AB-40).
 *
 * Regras preservadas do cálculo original:
 *  1. Só entra cardápio ativo que tenha previsão confirmada com ocupação > 0.
 *  2. A quantidade por porção da ficha já é o insumo necessário; o fator do
 *     cardápio (`porcoes_por_pax`) multiplica por pessoa e o fator de correção
 *     da ficha é aplicado por cima.
 *  3. Insumo sem `insumoId` cai no agrupamento por nome (compatibilidade com
 *     fichas antigas importadas de planilha).
 *  4. `comprar` nunca é negativo.
 */

export type NecessidadeInsumo = {
  insumoId: string;
  insumoNome: string;
  unidade: string;
  necessario: number;
  disponivel: number;
  comprar: number;
};

export type DiaNecessidade = {
  data: string;
  servico: string;
  ocupacao: number;
  adultosEquivalentes: number;
  menu: string;
};

export type ResultadoNecessidade = {
  dias: DiaNecessidade[];
  necessidades: NecessidadeInsumo[];
  avisos: string[];
};

export type OcorrenciaSelecionada = { data: string; servico: string };

export type OpcoesNecessidade = {
  dataInicio?: string;
  dataFim?: string;
  /**
   * Seleção explícita de ocorrências (data + serviço). Quando presente, o
   * cálculo considera SOMENTE esses pares — é o que permite incluir a ceia de
   * 24/12 e o almoço de 25/12 deixando o café da manhã de fora, como o
   * briefing pede. Sem isso a seleção virava um intervalo de datas.
   */
  ocorrencias?: OcorrenciaSelecionada[];
};

type Tx = Parameters<Parameters<typeof withTenantTx>[1]>[0];

export async function calcularNecessidadeDoPeriodo(
  tx: Tx,
  tenantId: string,
  opcoes: OpcoesNecessidade,
): Promise<ResultadoNecessidade> {
  // Intervalo do SQL: vem das opções ou dos extremos da seleção explícita.
  const datasSelecionadas = (opcoes.ocorrencias ?? []).map((item) => item.data).sort();
  const dataInicio = opcoes.dataInicio ?? datasSelecionadas[0] ?? "";
  const dataFim = opcoes.dataFim ?? datasSelecionadas.at(-1) ?? "";
  if (!dataInicio || !dataFim) {
    return {
      dias: [],
      necessidades: [],
      avisos: ["Nenhuma ocorrência selecionada."],
    };
  }

  const menus = await tx
    .select()
    .from(abCardapiosTable)
    .where(
      and(
        eq(abCardapiosTable.tenantId, tenantId),
        eq(abCardapiosTable.ativo, true),
        gte(abCardapiosTable.data, dataInicio),
        lte(abCardapiosTable.data, dataFim),
      ),
    )
    .orderBy(asc(abCardapiosTable.data), asc(abCardapiosTable.servico));

  const previsoes = await tx
    .select()
    .from(abBriffingPrevisoesTable)
    .where(
      and(
        eq(abBriffingPrevisoesTable.tenantId, tenantId),
        gte(abBriffingPrevisoesTable.data, dataInicio),
        lte(abBriffingPrevisoesTable.data, dataFim),
      ),
    );

  const menuIds = menus.map((menu) => menu.id);
  const itens = menuIds.length
    ? await tx
        .select()
        .from(abCardapioItensTable)
        .where(
          and(
            eq(abCardapioItensTable.tenantId, tenantId),
            inArray(abCardapioItensTable.cardapioId, menuIds),
          ),
        )
    : [];

  const fichaIds = [...new Set(itens.map((item) => item.fichaId))];
  const fichas = fichaIds.length
    ? await tx
        .select()
        .from(abFichasTecnicasTable)
        .where(
          and(
            eq(abFichasTecnicasTable.tenantId, tenantId),
            inArray(abFichasTecnicasTable.id, fichaIds),
          ),
        )
    : [];
  const insumos = fichaIds.length
    ? await tx
        .select()
        .from(abFichaInsumosTable)
        .where(
          and(
            eq(abFichaInsumosTable.tenantId, tenantId),
            inArray(abFichaInsumosTable.fichaId, fichaIds),
          ),
        )
    : [];

  const saldos = await tx
    .select()
    .from(abEstoqueInsumosTable)
    .where(eq(abEstoqueInsumosTable.tenantId, tenantId));

  return calcularNecessidadesDe(
    { menus, previsoes, itens, fichas, insumos, saldos },
    opcoes,
  );
}

export type DadosNecessidade = {
  menus: Array<typeof abCardapiosTable.$inferSelect>;
  previsoes: Array<typeof abBriffingPrevisoesTable.$inferSelect>;
  itens: Array<typeof abCardapioItensTable.$inferSelect>;
  fichas: Array<typeof abFichasTecnicasTable.$inferSelect>;
  insumos: Array<typeof abFichaInsumosTable.$inferSelect>;
  saldos: Array<typeof abEstoqueInsumosTable.$inferSelect>;
};

/**
 * Cálculo puro da necessidade. Sem banco, sem tenant: recebe as linhas já
 * carregadas. Extraído para ser testável — a regra de seleção por ocorrência é
 * o coração do fluxo "Revisar datas e serviços" e precisa de teste próprio.
 */
export function calcularNecessidadesDe(
  dados: DadosNecessidade,
  opcoes: OpcoesNecessidade,
): ResultadoNecessidade {
  const { menus, previsoes, itens, fichas, insumos, saldos } = dados;
  const chaves = opcoes.ocorrencias
    ? new Set(opcoes.ocorrencias.map((item) => `${item.data}|${item.servico}`))
    : null;

  // Aviso de seleção vazia continua valendo para o caminho puro.
  if (chaves && chaves.size === 0) {
    return { dias: [], necessidades: [], avisos: ["Nenhuma ocorrência selecionada."] };
  }

  const porFicha = new Map(fichas.map((ficha) => [ficha.id, ficha]));
  const insumosPorFicha = new Map<string, typeof insumos>();
  for (const insumo of insumos) {
    const lista = insumosPorFicha.get(insumo.fichaId) ?? [];
    lista.push(insumo);
    insumosPorFicha.set(insumo.fichaId, lista);
  }
  const saldoPorInsumo = new Map<string, number>();
  for (const saldo of saldos) {
    saldoPorInsumo.set(
      saldo.insumoId,
      (saldoPorInsumo.get(saldo.insumoId) ?? 0) + Number(saldo.quantidade),
    );
  }

  const acumulado = new Map<string, NecessidadeInsumo>();
  const dias: DiaNecessidade[] = [];
  const avisos: string[] = [];

  let menusSemPrevisao = 0;
  let itensSemFicha = 0;
  let itensSemPorcao = 0;

  for (const menu of menus) {
    if (chaves && !chaves.has(`${menu.data}|${menu.servico}`)) continue;

    const previsao = previsoes.find(
      (item) => item.data === menu.data && item.servico === menu.servico,
    );
    if (!previsao || previsao.ocupacao <= 0) {
      menusSemPrevisao += 1;
      continue;
    }

    const itensMenu = itens.filter((item) => item.cardapioId === menu.id);
    const baseProducao =
      previsao.adultosEquivalentes == null
        ? previsao.ocupacao
        : Number(previsao.adultosEquivalentes);

    dias.push({
      adultosEquivalentes: baseProducao,
      data: menu.data,
      servico: menu.servico,
      ocupacao: previsao.ocupacao,
      menu: menu.nome,
    });

    for (const item of itensMenu) {
      const ficha = porFicha.get(item.fichaId);
      if (!ficha) {
        itensSemFicha += 1;
        continue;
      }

      const listaFicha = insumosPorFicha.get(ficha.id) ?? [];
      const fator = Number(item.porcoesPorPax);
      if (!Number.isFinite(fator) || fator <= 0) {
        itensSemPorcao += 1;
        continue;
      }

      for (const insumo of listaFicha) {
        const quantidade =
          Number(insumo.quantidadePorPorcao) *
          fator *
          baseProducao *
          (Number(insumo.fatorCorrecao) || 1);
        const chave = `${insumo.insumoId ?? insumo.insumoNome}|${insumo.unidadeBase}`;
        const atual = acumulado.get(chave) ?? {
          insumoId: insumo.insumoId ?? insumo.insumoNome,
          insumoNome: insumo.insumoNome,
          unidade: insumo.unidadeBase,
          necessario: 0,
          disponivel: insumo.insumoId ? (saldoPorInsumo.get(insumo.insumoId) ?? 0) : 0,
          comprar: 0,
        };
        atual.necessario += quantidade;
        acumulado.set(chave, atual);
      }
    }
  }

  if (menus.length === 0) {
    avisos.push("Nenhum cardápio ativo no período selecionado.");
  }
  if (chaves && dias.length === 0) {
    avisos.push(
      "Nenhuma das ocorrências selecionadas tem cardápio e previsão confirmada.",
    );
  }
  if (menusSemPrevisao > 0) {
    avisos.push(
      `${menusSemPrevisao} cardápio(s) sem previsão de público confirmada — ficaram fora do cálculo.`,
    );
  }
  if (itensSemFicha > 0) {
    avisos.push(`${itensSemFicha} item(ns) de cardápio sem ficha técnica vinculada.`);
  }
  if (itensSemPorcao > 0) {
    avisos.push(`${itensSemPorcao} item(ns) de cardápio sem porções por hóspede válidas.`);
  }

  const necessidades = [...acumulado.values()]
    .map((item) => ({
      ...item,
      necessario: Number(item.necessario.toFixed(3)),
      disponivel: Number(item.disponivel.toFixed(3)),
      comprar: Number(Math.max(0, item.necessario - item.disponivel).toFixed(3)),
    }))
    .sort((a, b) => a.insumoNome.localeCompare(b.insumoNome));

  if (necessidades.length > 0) {
    avisos.push(
      "Gramaturas de categoria não aplicadas: rendimento final das fichas precisa ser validado.",
    );
  }

  return { dias, necessidades, avisos };
}
