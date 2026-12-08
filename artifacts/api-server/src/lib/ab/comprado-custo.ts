/**
 * Item comprado de fornecedor — quantidade e custo.
 *
 * Função PURA, sem banco: recebe a quantidade na MEDIDA do cardápio (unidade,
 * kg, litro…) e o preço do insumo no catálogo (sempre por unidade base: g, ml
 * ou un) e devolve o custo. A conversão é explícita porque o erro clássico é
 * multiplicar "2 kg" por preço em grama e subestimar o custo em 1.000×.
 *
 * Unidade incompatível (ex.: item em "unidade", insumo em "g") NÃO vira custo
 * zero: devolve `null` e a rota registra a pendência. Zero silencioso mentiria
 * sobre o CMV.
 */

const ARREDONDAR = (valor: number, casas = 4) => {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
};

type Familia = "massa" | "volume" | "contagem";

type Unidade = { familia: Familia; fator: number };

/**
 * `fator` é quantas unidades-base existem em 1 unidade.
 * Massa → base grama; volume → base mililitro; contagem → base unidade.
 */
const UNIDADES: Record<string, Unidade> = {
  g: { familia: "massa", fator: 1 },
  gr: { familia: "massa", fator: 1 },
  grama: { familia: "massa", fator: 1 },
  gramas: { familia: "massa", fator: 1 },
  kg: { familia: "massa", fator: 1000 },
  quilo: { familia: "massa", fator: 1000 },
  quilos: { familia: "massa", fator: 1000 },
  ml: { familia: "volume", fator: 1 },
  l: { familia: "volume", fator: 1000 },
  lt: { familia: "volume", fator: 1000 },
  litro: { familia: "volume", fator: 1000 },
  litros: { familia: "volume", fator: 1000 },
  un: { familia: "contagem", fator: 1 },
  und: { familia: "contagem", fator: 1 },
  unid: { familia: "contagem", fator: 1 },
  unidade: { familia: "contagem", fator: 1 },
  unidades: { familia: "contagem", fator: 1 },
  fatia: { familia: "contagem", fator: 1 },
  fatias: { familia: "contagem", fator: 1 },
  porcao: { familia: "contagem", fator: 1 },
  porcoes: { familia: "contagem", fator: 1 },
  inteira: { familia: "contagem", fator: 1 },
};

/** Normaliza a unidade (maiúsculas, acentos e espaços não podem mudar o cálculo). */
export function unidadeDe(valor: string | null | undefined): Unidade | null {
  if (!valor) return null;
  const chave = valor
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return UNIDADES[chave] ?? null;
}

/**
 * Converte `quantidade` da medida do cardápio para a unidade do insumo.
 * Devolve `null` quando as famílias não batem (massa × volume × contagem).
 */
export function quantidadeNaUnidadeDoInsumo(
  quantidade: number,
  medida: string | null | undefined,
  unidadeInsumo: string | null | undefined,
): number | null {
  if (!Number.isFinite(quantidade) || quantidade < 0) return null;
  const de = unidadeDe(medida);
  const para = unidadeDe(unidadeInsumo);
  if (!de || !para || de.familia !== para.familia) return null;
  return ARREDONDAR((quantidade * de.fator) / para.fator, 6);
}

export type CustoComprado = {
  /** Custo total do item, na moeda do catálogo. `null` = não apurado. */
  custo: number | null;
  /** Quantidade convertida para a unidade do insumo (auditoria do cálculo). */
  quantidadeNoInsumo: number | null;
  motivo: string | null;
};

/**
 * Custo do item comprado: quantidade × preço do insumo.
 * `motivo` explica por que não foi possível apurar — nunca devolve 0 fingindo.
 */
export function custoDoComprado(entrada: {
  quantidade: number;
  medida: string | null | undefined;
  unidadeInsumo: string | null | undefined;
  precoUnitario: number | null | undefined;
}): CustoComprado {
  if (entrada.precoUnitario === null || entrada.precoUnitario === undefined || !Number.isFinite(entrada.precoUnitario)) {
    return { custo: null, quantidadeNoInsumo: null, motivo: "insumo sem preço" };
  }
  const quantidadeNoInsumo = quantidadeNaUnidadeDoInsumo(entrada.quantidade, entrada.medida, entrada.unidadeInsumo);
  if (quantidadeNoInsumo === null) {
    return {
      custo: null,
      quantidadeNoInsumo: null,
      motivo: `unidade do cardápio (${entrada.medida ?? "não informada"}) incompatível com a do insumo (${entrada.unidadeInsumo ?? "não informada"})`,
    };
  }
  return { custo: ARREDONDAR(quantidadeNoInsumo * entrada.precoUnitario, 4), quantidadeNoInsumo, motivo: null };
}

/** Quantidade a comprar: porção por hóspede × pax. `null` quando a porção não foi informada. */
export function quantidadeComprada(base: number, quantidadePorPax: number | null | undefined): number | null {
  if (quantidadePorPax === null || quantidadePorPax === undefined) return null;
  if (!Number.isFinite(base) || !Number.isFinite(quantidadePorPax) || base < 0 || quantidadePorPax < 0) return null;
  return ARREDONDAR(base * quantidadePorPax, 3);
}
