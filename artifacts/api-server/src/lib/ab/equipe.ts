/**
 * Dimensionamento de equipe e custo de extras — A&B.
 *
 * Função PURA. A missão é explícita: **não usar um único índice de
 * produtividade para todas as funções**. Um cozinheiro produz refeições, um
 * confeiteiro produz sobremesas, um auxiliar de copa lava. Comparar todos pelo
 * mesmo número esconde falta de pessoal na praça certa.
 *
 * Regras:
 *
 *  - Cada função tem sua produtividade (`refeicoesPorHora`) e sua jornada
 *    disponível. O dimensionamento é por função e depois consolidado.
 *  - Complexidade do cardápio entra como fator multiplicativo (receitas com
 *    muitas etapas reduzem a produtividade efetiva).
 *  - Extra só é sugerido quando há déficit real; o custo usa a tabela de
 *    valores por tipo de dia (útil/sábado/domingo/feriado), nunca um valor
 *    único.
 *  - Convocar extra é decisão humana: o retorno é SUGESTÃO com custo, não
 *    contratação.
 */

export type FuncaoDimensionada = {
  funcao: string;
  /** Refeições que uma pessoa da função processa por hora. */
  refeicoesPorHora: number;
  /** Horas efetivas de uma pessoa na função no serviço. */
  horasDisponiveis: number;
  /** Profissionais já escalados. */
  profissionaisDisponiveis: number;
  custoHora?: number | null;
};

export type ResultadoDimensionamento = {
  refeicoes: number;
  fatorComplexidade: number;
  porFuncao: Array<{
    funcao: string;
    horasNecessarias: number;
    profissionaisNecessarios: number;
    profissionaisDisponiveis: number;
    deficit: number;
    horasPlanejadas: number;
    custoPrevisto: number | null;
  }>;
  profissionaisNecessarios: number;
  profissionaisDisponiveis: number;
  deficitTotal: number;
  horasPlanejadas: number;
  custoPrevisto: number | null;
  pendencias: string[];
};

function arredondar(valor: number, casas = 2): number {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
}

function positivo(valor: number, campo: string): number {
  if (!Number.isFinite(valor) || valor <= 0) throw new Error(`${campo} precisa ser maior que zero`);
  return valor;
}

function naoNegativo(valor: number, campo: string): number {
  if (!Number.isFinite(valor) || valor < 0) throw new Error(`${campo} não pode ser negativo`);
  return valor;
}

export function dimensionarEquipe(entrada: {
  refeicoes: number;
  funcoes: FuncaoDimensionada[];
  /** 1 = cardápio simples; 1,3 = 30% mais tempo por complexidade. */
  fatorComplexidade?: number;
}): ResultadoDimensionamento {
  const refeicoes = naoNegativo(entrada.refeicoes, "refeições");
  const complexidade = entrada.fatorComplexidade ?? 1;
  if (!Number.isFinite(complexidade) || complexidade <= 0) throw new Error("fator de complexidade inválido");

  const pendencias: string[] = [];
  const porFuncao: ResultadoDimensionamento["porFuncao"] = [];
  let necessarios = 0;
  let disponiveis = 0;
  let horas = 0;
  let custoTotal = 0;
  let algumaFuncaoSemCusto = false;

  for (const funcao of entrada.funcoes) {
    positivo(funcao.refeicoesPorHora, `produtividade de ${funcao.funcao}`);
    positivo(funcao.horasDisponiveis, `jornada de ${funcao.funcao}`);
    const disp = naoNegativo(funcao.profissionaisDisponiveis, `disponíveis de ${funcao.funcao}`);

    const horasNecessarias = refeicoes > 0 ? (refeicoes * complexidade) / funcao.refeicoesPorHora : 0;
    const necessariosFuncao = horasNecessarias > 0 ? Math.ceil(horasNecessarias / funcao.horasDisponiveis) : 0;
    const deficit = Math.max(0, necessariosFuncao - disp);
    const horasPlanejadas = arredondar(necessariosFuncao * funcao.horasDisponiveis);

    let custoFuncao: number | null = null;
    if (funcao.custoHora !== undefined && funcao.custoHora !== null && Number.isFinite(funcao.custoHora) && funcao.custoHora >= 0) {
      custoFuncao = arredondar(horasPlanejadas * funcao.custoHora);
      custoTotal += custoFuncao;
    } else {
      algumaFuncaoSemCusto = true;
      pendencias.push(`Função "${funcao.funcao}" sem custo/hora: custo previsto fica parcial.`);
    }

    necessarios += necessariosFuncao;
    disponiveis += disp;
    horas += horasPlanejadas;
    porFuncao.push({
      funcao: funcao.funcao,
      horasNecessarias: arredondar(horasNecessarias),
      profissionaisNecessarios: necessariosFuncao,
      profissionaisDisponiveis: disp,
      deficit,
      horasPlanejadas,
      custoPrevisto: custoFuncao,
    });
  }

  return {
    refeicoes,
    fatorComplexidade: complexidade,
    porFuncao,
    profissionaisNecessarios: necessarios,
    profissionaisDisponiveis: disponiveis,
    deficitTotal: Math.max(0, necessarios - disponiveis),
    horasPlanejadas: arredondar(horas),
    custoPrevisto: algumaFuncaoSemCusto ? null : arredondar(custoTotal),
    pendencias,
  };
}

export type TipoDiaExtra = "util" | "sabado" | "domingo" | "feriado";

export type ValorExtra = {
  tipoDia: TipoDiaExtra;
  /** Valor por dia (turno) ou por hora, conforme `base`. */
  valor: number;
  base: "dia" | "hora";
};

/**
 * Custo de extras por tipo de dia.
 *
 * A tabela do hotel pode ter dia útil, sábado, domingo e feriado com valores
 * diferentes. Tipo de dia sem valor cadastrado é pendência — não usa o valor
 * do dia útil "por aproximação".
 */
export function custoExtras(entrada: {
  convocacoes: Array<{ tipoDia: TipoDiaExtra; quantidade: number; horas?: number }>;
  valores: ValorExtra[];
}): { custo: number; porTipoDia: Array<{ tipoDia: TipoDiaExtra; quantidade: number; custo: number }>; pendencias: string[] } {
  const pendencias: string[] = [];
  const porTipoDia: Array<{ tipoDia: TipoDiaExtra; quantidade: number; custo: number }> = [];
  let total = 0;

  for (const convocacao of entrada.convocacoes) {
    const quantidade = naoNegativo(convocacao.quantidade, "quantidade de extras");
    if (quantidade === 0) continue;
    const opcoes = entrada.valores.filter((item) => item.tipoDia === convocacao.tipoDia);
    if (opcoes.length === 0) {
      pendencias.push(`Sem valor cadastrado para extra em ${convocacao.tipoDia}.`);
      porTipoDia.push({ tipoDia: convocacao.tipoDia, quantidade, custo: 0 });
      continue;
    }
    // Preferência: valor por dia (turno fechado). Se só existe hora, exige horas.
    const porDia = opcoes.find((item) => item.base === "dia");
    const porHora = opcoes.find((item) => item.base === "hora");
    let custo = 0;
    if (porDia) {
      custo = quantidade * porDia.valor;
    } else if (porHora) {
      const horas = convocacao.horas ?? 8;
      if (!Number.isFinite(horas) || horas <= 0) throw new Error(`Horas inválidas para extra em ${convocacao.tipoDia}`);
      custo = quantidade * horas * porHora.valor;
    }
    total += custo;
    porTipoDia.push({ tipoDia: convocacao.tipoDia, quantidade, custo: arredondar(custo) });
  }

  return { custo: arredondar(total), porTipoDia, pendencias };
}

/** Indicadores de produtividade da equipe no período. */
export function indicadoresProdutividade(entrada: {
  atendimentos: number;
  horasTrabalhadas: number;
  custoMaoDeObra: number;
}): { atendimentosPorHora: number | null; custoPorAtendimento: number | null } {
  const atendimentos = naoNegativo(entrada.atendimentos, "atendimentos");
  const horas = naoNegativo(entrada.horasTrabalhadas, "horas trabalhadas");
  const custo = naoNegativo(entrada.custoMaoDeObra, "custo de mão de obra");
  return {
    atendimentosPorHora: horas > 0 ? arredondar(atendimentos / horas, 2) : null,
    custoPorAtendimento: atendimentos > 0 ? arredondar(custo / atendimentos, 2) : null,
  };
}
