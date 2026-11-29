/**
 * Rateio do buffet — A&B.
 *
 * Função PURA. Transforma a demanda (adultos equivalentes) em quilos prontos
 * por posição do buffet, respeitando a gramatura aprovada pelo hotel e o
 * percentual de cada prato dentro do grupo.
 *
 * O erro que este módulo existe para impedir: multiplicar TODOS os pratos de
 * proteína pela quantidade de hóspedes. Se são 200 pessoas e 300 g de proteína
 * por pessoa, a necessidade é 60 kg de proteína no total — distribuídos entre
 * gado, frango, peixe e suíno —, e não 60 kg de cada um.
 *
 * Percentual que não fecha 100% dentro do grupo é ERRO, não ajuste silencioso:
 * ratear o que sobrou para o primeiro prato muda o cardápio aprovado.
 */

export const POSICOES_BUFFET = [
  "gado",
  "carne_com_molho",
  "frango",
  "peixe",
  "suino_cordeiro",
  "massa_1",
  "massa_2",
  "lasanha",
  "arroz",
  "feijao",
  "risoto",
  "fritura_1",
  "fritura_2",
  "caramelado",
  "recheado_1",
  "recheado_2",
  "farofa",
  "salada",
  "churrasco",
  "sopa",
  "sobremesa",
  "pao",
  "confeitaria",
  "bebida",
  "acompanhamento",
  "outro",
] as const;

export type PosicaoBuffet = (typeof POSICOES_BUFFET)[number];

/** Grupo que compartilha a gramatura. `outro` não entra no rateio. */
export const GRUPOS_RATEIO = ["proteina", "acompanhamento"] as const;
export type GrupoRateio = (typeof GRUPOS_RATEIO)[number];

export type ItemRateio = {
  id: string;
  nome: string;
  grupo: GrupoRateio | "outro";
  posicao: PosicaoBuffet;
  /** Percentual dentro do grupo (0..100). Obrigatório para proteína/acompanhamento. */
  percentual: number | null;
  /** Peso da porção pronta em gramas, quando a ficha informa. */
  pesoPorcaoG?: number | null;
};

export type ItemRateado = {
  id: string;
  nome: string;
  posicao: PosicaoBuffet;
  grupo: GrupoRateio | "outro";
  percentual: number | null;
  /** Peso pronto necessário para a demanda (g). */
  pesoG: number;
  /** Porções equivalentes, quando o peso da porção é conhecido. */
  porcoes: number | null;
  /** Aviso específico do item (ex.: porção não informada). */
  pendencias: string[];
};

export type ResultadoRateio = {
  baseEquivalentes: number;
  gramaturas: Record<GrupoRateio, number>;
  grupos: Array<{
    grupo: GrupoRateio;
    gramatura: number;
    totalG: number;
    percentualTotal: number;
    itens: ItemRateado[];
  }>;
  itens: ItemRateado[];
  pendencias: string[];
};

function arredondar(valor: number, casas = 3): number {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
}

function numeroNaoNegativo(valor: number, campo: string): number {
  if (!Number.isFinite(valor) || valor < 0) throw new Error(`${campo} precisa ser ≥ 0`);
  return valor;
}

/**
 * Rateia a necessidade de produção entre os pratos do cardápio.
 *
 * @param baseEquivalentes adultos equivalentes (NÃO pessoas reais)
 * @param gramaturas gramatura pronta por adulto equivalente, em gramas
 */
export function ratearBuffet(entrada: {
  baseEquivalentes: number;
  gramaturas: Partial<Record<GrupoRateio, number>>;
  itens: ItemRateio[];
  /** Tolerância para soma dos percentuais (padrão 0,01 p.p.). */
  toleranciaPercentual?: number;
}): ResultadoRateio {
  const base = numeroNaoNegativo(entrada.baseEquivalentes, "base de adultos equivalentes");
  const tolerancia = entrada.toleranciaPercentual ?? 0.01;
  const pendencias: string[] = [];
  const grupos: ResultadoRateio["grupos"] = [];
  const todosItens: ItemRateado[] = [];

  for (const grupo of GRUPOS_RATEIO) {
    const gramatura = entrada.gramaturas[grupo];
    const itens = entrada.itens.filter((item) => item.grupo === grupo);

    if (itens.length === 0) {
      if (gramatura && gramatura > 0) {
        pendencias.push(`Gramatura de ${grupo} informada, mas o cardápio não tem prato desse grupo.`);
      }
      continue;
    }
    if (gramatura === undefined || gramatura === null) {
      pendencias.push(`Gramatura de ${grupo} não parametrizada — rateio não calculado.`);
      grupos.push({ grupo, gramatura: 0, totalG: 0, percentualTotal: 0, itens: [] });
      continue;
    }
    numeroNaoNegativo(gramatura, `gramatura de ${grupo}`);

    let percentualTotal = 0;
    const semPercentual: string[] = [];
    for (const item of itens) {
      if (item.percentual === null || item.percentual === undefined) {
        semPercentual.push(item.nome);
        continue;
      }
      if (!Number.isFinite(item.percentual) || item.percentual < 0 || item.percentual > 100) {
        throw new Error(`Percentual inválido em "${item.nome}": ${item.percentual}`);
      }
      percentualTotal += item.percentual;
    }
    if (semPercentual.length > 0) {
      throw new Error(`Informe o percentual de todos os pratos de ${grupo}: ${semPercentual.join(", ")}.`);
    }
    if (Math.abs(percentualTotal - 100) > tolerancia) {
      throw new Error(`Os percentuais de ${grupo} somam ${arredondar(percentualTotal, 2)}%; é preciso totalizar 100%.`);
    }

    // 60 kg de proteína para 200 pessoas × 300 g — UMA vez por grupo.
    const totalG = arredondar(base * gramatura, 3);
    const itensRateados: ItemRateado[] = itens.map((item) => {
      const pesoG = arredondar((totalG * (item.percentual ?? 0)) / 100, 3);
      const itemPendencias: string[] = [];
      let porcoes: number | null = null;
      if (item.pesoPorcaoG === undefined || item.pesoPorcaoG === null || item.pesoPorcaoG <= 0) {
        itemPendencias.push(`"${item.nome}": peso da porção não informado na ficha — porções não calculadas.`);
      } else {
        porcoes = arredondar(pesoG / item.pesoPorcaoG);
      }
      return {
        id: item.id,
        nome: item.nome,
        posicao: item.posicao,
        grupo: item.grupo,
        percentual: item.percentual,
        pesoG,
        porcoes,
        pendencias: itemPendencias,
      };
    });

    for (const item of itensRateados) {
      pendencias.push(...item.pendencias);
      todosItens.push(item);
    }
    grupos.push({
      grupo,
      gramatura,
      totalG,
      percentualTotal: arredondar(percentualTotal, 2),
      itens: itensRateados,
    });
  }

  const outros = entrada.itens.filter((item) => item.grupo === "outro");
  for (const item of outros) {
    // Posições sem gramatura (salada, sobremesa, pão) não recebem rateio
    // automático; entram no plano com necessidade pendente de definição.
    todosItens.push({
      id: item.id,
      nome: item.nome,
      posicao: item.posicao,
      grupo: "outro",
      percentual: item.percentual,
      pesoG: 0,
      porcoes: null,
      pendencias: [`"${item.nome}": posição sem gramatura configurada — necessidade pendente.`],
    });
    pendencias.push(`"${item.nome}": posição sem gramatura configurada — necessidade pendente.`);
  }

  if (base === 0) {
    pendencias.push("Demanda zero confirmada: nenhuma produção necessária.");
  }

  return {
    baseEquivalentes: base,
    gramaturas: {
      proteina: entrada.gramaturas.proteina ?? 0,
      acompanhamento: entrada.gramaturas.acompanhamento ?? 0,
    },
    grupos,
    itens: todosItens,
    pendencias,
  };
}
