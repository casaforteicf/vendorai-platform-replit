/**
 * CMV, custos e lucratividade do restaurante — A&B.
 *
 * Funções PURAS. A metodologia é a da missão:
 *
 *   CMV real = estoque inicial + compras líquidas − estoque final + ajustes
 *   CMV %    = CMV atribuível ÷ receita atribuível × 100
 *
 * O que este módulo NÃO faz, de propósito:
 *
 *  - **Não usa o valor da diária como receita do restaurante.** Receita
 *    atribuível é um parâmetro aprovado pelo financeiro (parcela da diária por
 *    tipo de pensionamento); sem parâmetro, o CMV% fica "Não apurado".
 *  - **Não soma transferência interna.** Ela muda o saldo de duas posições e
 *    se anula no consolidado; contá-la como compra/consumo inflaria o CMV.
 *  - **Não mistura mão de obra, energia e gás no CMV de alimentos.** Esses
 *    custos entram no resultado operacional, em linhas separadas.
 *  - **Não conta a mesma perda duas vezes.** A sobra já está dentro do CMV
 *    pelo consumo do insumo; o módulo devolve o custo da perda como indicador,
 *    não como parcela adicional do CMV.
 */

export type CustoOperacional = {
  /** `alimentos` e `bebidas` compõem o CMV; o resto é despesa operacional. */
  categoria:
    | "alimentos"
    | "bebidas"
    | "mao_de_obra_fixa"
    | "extras"
    | "energia"
    | "gas"
    | "agua"
    | "limpeza"
    | "manutencao"
    | "outros";
  descricao: string;
  valor: number;
};

export type CmvReal = {
  estoqueInicial: number;
  comprasLiquidas: number;
  estoqueFinal: number;
  ajustes: number;
  /** Receita atribuível ao restaurante. `null` = não informada. */
  receita: number | null;
  cmv: number;
  /** Percentual (0..100) ou `null` quando não há receita válida. */
  cmvPercentual: number | null;
  formula: string;
  pendencias: string[];
};

function arredondar(valor: number, casas = 2): number {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
}

function naoNegativo(valor: number, campo: string): number {
  if (!Number.isFinite(valor) || valor < 0) throw new Error(`${campo} não pode ser negativo`);
  return valor;
}

/**
 * CMV real do período.
 *
 * `ajustes` é a soma DOCUMENTADA de quebras/inventários (positivo aumenta o
 * CMV). O sinal fica na entrada para o operador saber o que está somando.
 */
export function calcularCmvReal(entrada: {
  estoqueInicial: number;
  comprasLiquidas: number;
  estoqueFinal: number;
  ajustes?: number;
  receita?: number | null;
}): CmvReal {
  const inicial = naoNegativo(entrada.estoqueInicial, "estoque inicial");
  const compras = naoNegativo(entrada.comprasLiquidas, "compras líquidas");
  const final = naoNegativo(entrada.estoqueFinal, "estoque final");
  const ajustes = entrada.ajustes ?? 0;
  if (!Number.isFinite(ajustes)) throw new Error("ajustes inválidos");

  const cmv = arredondar(inicial + compras - final + ajustes);
  const pendencias: string[] = [];
  if (cmv < 0) {
    pendencias.push("CMV negativo: as compras e o estoque inicial não cobrem o estoque final. Confira a contagem do inventário.");
  }

  let receita: number | null = null;
  if (entrada.receita !== undefined && entrada.receita !== null) {
    if (!Number.isFinite(entrada.receita) || entrada.receita <= 0) {
      pendencias.push("Receita atribuível inválida: CMV percentual não apurado.");
    } else {
      receita = entrada.receita;
    }
  } else {
    pendencias.push("Receita atribuível não informada: CMV percentual não apurado.");
  }

  return {
    estoqueInicial: inicial,
    comprasLiquidas: compras,
    estoqueFinal: final,
    ajustes,
    receita,
    cmv,
    cmvPercentual: receita === null ? null : arredondar((cmv / receita) * 100, 2),
    formula: "estoque inicial + compras líquidas − estoque final + ajustes",
    pendencias,
  };
}

/**
 * CMV projetado de um cardápio/serviço a partir do custo das porções.
 *
 * A perda prevista entra como componente do custo (é custo esperado), mas o
 * custo de sobra JÁ OBSERVADA não pode ser somado aqui de novo.
 */
export function calcularCmvProjetado(entrada: {
  itens: Array<{ nome: string; porcoes: number; custoPorPorcao: number }>;
  receitaPrevista?: number | null;
  perdaPrevista?: number;
}): { custoIngredientes: number; cmvProjetado: number; cmvPercentual: number | null; pendencias: string[] } {
  const pendencias: string[] = [];
  let custo = 0;
  for (const item of entrada.itens) {
    if (!Number.isFinite(item.porcoes) || item.porcoes < 0) {
      pendencias.push(`"${item.nome}": porções inválidas.`);
      continue;
    }
    if (!Number.isFinite(item.custoPorPorcao) || item.custoPorPorcao < 0) {
      pendencias.push(`"${item.nome}": custo por porção não informado — item fora do CMV projetado.`);
      continue;
    }
    custo += item.porcoes * item.custoPorPorcao;
  }
  const perda = entrada.perdaPrevista ?? 0;
  if (!Number.isFinite(perda) || perda < 0) throw new Error("perda prevista inválida");
  const total = arredondar(custo + perda);

  let percentual: number | null = null;
  if (entrada.receitaPrevista && entrada.receitaPrevista > 0) {
    percentual = arredondar((total / entrada.receitaPrevista) * 100, 2);
  } else {
    pendencias.push("Receita prevista não informada: CMV projetado sem percentual.");
  }

  return {
    custoIngredientes: arredondar(custo),
    cmvProjetado: total,
    cmvPercentual: percentual,
    pendencias,
  };
}

export type ResultadoOperacional = {
  receita: number;
  cmvAlimentos: number;
  cmvBebidas: number;
  cmvTotal: number;
  margemContribuicao: number;
  margemContribuicaoPercentual: number | null;
  despesasOperacionais: number;
  resultadoOperacional: number;
  margemOperacionalPercentual: number | null;
  custoMaoDeObra: number;
  pendencias: string[];
};

/**
 * Resultado do restaurante separando CMV de despesas operacionais.
 *
 * `custos` é a lista de linhas por categoria; só `alimentos` e `bebidas`
 * entram no CMV. Todo o resto reduz o resultado, nunca o CMV.
 */
export function calcularResultado(entrada: {
  receita: number | null;
  custos: CustoOperacional[];
  cmvEstoque?: number;
}): ResultadoOperacional {
  const receita = entrada.receita ?? 0;
  if (!Number.isFinite(receita) || receita < 0) throw new Error("receita inválida");

  let cmvAlimentos = 0;
  let cmvBebidas = 0;
  let despesas = 0;
  let maoDeObra = 0;
  const pendencias: string[] = [];

  for (const custo of entrada.custos) {
    if (!Number.isFinite(custo.valor) || custo.valor < 0) {
      pendencias.push(`Custo "${custo.descricao}" inválido — ignorado.`);
      continue;
    }
    switch (custo.categoria) {
      case "alimentos":
        cmvAlimentos += custo.valor;
        break;
      case "bebidas":
        cmvBebidas += custo.valor;
        break;
      case "mao_de_obra_fixa":
        maoDeObra += custo.valor;
        despesas += custo.valor;
        break;
      case "extras":
        maoDeObra += custo.valor;
        despesas += custo.valor;
        break;
      default:
        despesas += custo.valor;
    }
  }

  const manual = arredondar(cmvAlimentos + cmvBebidas);
  const cmvTotal = arredondar(entrada.cmvEstoque ?? manual);
  if (entrada.cmvEstoque != null && manual !== 0 && manual !== cmvTotal) {
    pendencias.push("CMV manual diverge do estoque. O resultado usa somente o CMV de estoque. Confira os lançamentos.");
  }
  const margemContribuicao = arredondar(receita - cmvTotal);
  const resultado = arredondar(margemContribuicao - despesas);
  if (receita === 0) pendencias.push("Sem receita atribuível: percentuais do restaurante não apurados.");

  return {
    receita: arredondar(receita),
    cmvAlimentos: arredondar(cmvAlimentos),
    cmvBebidas: arredondar(cmvBebidas),
    cmvTotal,
    margemContribuicao,
    margemContribuicaoPercentual: receita > 0 ? arredondar((margemContribuicao / receita) * 100, 2) : null,
    despesasOperacionais: arredondar(despesas),
    resultadoOperacional: resultado,
    margemOperacionalPercentual: receita > 0 ? arredondar((resultado / receita) * 100, 2) : null,
    custoMaoDeObra: arredondar(maoDeObra),
    pendencias,
  };
}

/**
 * Receita atribuível ao restaurante por pensionamento.
 *
 * Cada tipo de pensão tem um valor de alimentação por pessoa-dia definido pela
 * administração. Sem valor configurado, aquele tipo fica pendente — nunca cai
 * para o valor cheio da diária.
 */
export function calcularReceitaAtribuida(entrada: {
  pessoasPorPensionamento: Array<{ pensionamento: string; pessoasDia: number }>;
  valores: Array<{ pensionamento: string; valorPorPessoaDia: number }>;
}): { receita: number; pendencias: string[]; porPensionamento: Array<{ pensionamento: string; pessoasDia: number; valor: number }> } {
  const pendencias: string[] = [];
  const mapa = new Map(entrada.valores.map((item) => [item.pensionamento, item.valorPorPessoaDia]));
  const porPensionamento: Array<{ pensionamento: string; pessoasDia: number; valor: number }> = [];
  let receita = 0;

  for (const item of entrada.pessoasPorPensionamento) {
    if (!Number.isFinite(item.pessoasDia) || item.pessoasDia < 0) {
      pendencias.push(`Pensionamento "${item.pensionamento}": pessoas-dia inválidas.`);
      continue;
    }
    const valorUnitario = mapa.get(item.pensionamento);
    if (valorUnitario === undefined) {
      pendencias.push(`Pensionamento "${item.pensionamento}" sem valor de alimentação configurado.`);
      porPensionamento.push({ pensionamento: item.pensionamento, pessoasDia: item.pessoasDia, valor: 0 });
      continue;
    }
    if (!Number.isFinite(valorUnitario) || valorUnitario < 0) {
      pendencias.push(`Pensionamento "${item.pensionamento}": valor inválido.`);
      continue;
    }
    const valor = item.pessoasDia * valorUnitario;
    receita += valor;
    porPensionamento.push({ pensionamento: item.pensionamento, pessoasDia: item.pessoasDia, valor: arredondar(valor) });
  }

  return { receita: arredondar(receita), pendencias, porPensionamento };
}

/** Indicador de desperdício — custo informativo, já embutido no CMV. */
export function indicadoresDesperdicio(entrada: {
  registros: Array<{ kg: number; custo: number }>;
  refeicoesServidas: number;
  hospedesDia: number;
  cmv?: number | null;
}): { kg: number; custo: number; porRefeicao: number | null; porHospede: number | null; percentualSobreCmv: number | null } {
  const kg = arredondar(entrada.registros.reduce((soma, item) => soma + item.kg, 0), 3);
  const custo = arredondar(entrada.registros.reduce((soma, item) => soma + item.custo, 0));
  return {
    kg,
    custo,
    porRefeicao: entrada.refeicoesServidas > 0 ? arredondar(kg / entrada.refeicoesServidas, 4) : null,
    porHospede: entrada.hospedesDia > 0 ? arredondar(kg / entrada.hospedesDia, 4) : null,
    // Informativo: a sobra já está no CMV pelo consumo do insumo. O percentual
    // serve para acompanhar a meta de desperdício, não para somar de novo.
    percentualSobreCmv: entrada.cmv && entrada.cmv > 0 ? arredondar((custo / entrada.cmv) * 100, 2) : null,
  };
}

/** O CMV e o total de hóspedes-dia devem abranger o mesmo período. */
export function custoPorHospedeDia(cmv: number | null, hospedesDia: number): number | null {
  if (cmv === null || !Number.isFinite(cmv) || !Number.isFinite(hospedesDia) || hospedesDia <= 0) return null;
  return arredondar(cmv / hospedesDia);
}
