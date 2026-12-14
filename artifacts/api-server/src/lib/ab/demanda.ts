/**
 * Motor de demanda do restaurante — A&B.
 *
 * Funções PURAS: recebem a ocupação informada e os parâmetros do hotel e
 * devolvem a demanda de cada serviço. Nenhum acesso a banco aqui — a rota
 * `ab_demanda.ts` carrega os dados e persiste o resultado revisado.
 *
 * Conceitos que a operação NÃO pode confundir (e por isso ficam separados no
 * retorno):
 *
 *  - **Pessoas reais** (`pessoas`): quem precisa de atendimento, assento e
 *    equipe. É a soma direta de adultos + crianças + visitantes.
 *  - **Adultos equivalentes** (`adultosEquivalentes`): base de PRODUÇÃO e de
 *    consumo de ingredientes. A equivalência infantil (ex.: 50%) reduz a
 *    quantidade de comida, nunca o número de atendimentos.
 *  - **Demanda prevista** (`pessoasPrevistas`): pessoas reais × adesão do
 *    serviço × margem de segurança. É o número que dimensiona buffet e equipe.
 *
 * A adesão é um parâmetro do hotel por serviço (pensão completa não significa
 * 100% no café da manhã, e chegada depois do jantar zera aquele serviço). Sem
 * parâmetro informado, NÃO presumimos percentual: o campo fica `null` e a tela
 * mostra "não informado" até o gerente confirmar. Presumir 100% é a origem de
 * produção excessiva e de sobra.
 */

/** Serviços de alimentação suportados pelo schema (`ab_*`). */
export const SERVICOS_ALIMENTACAO = [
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

export type ServicoAlimentacao = (typeof SERVICOS_ALIMENTACAO)[number];

export type OcupacaoBase = {
  adultos: number;
  criancas: number;
  /** Faixas etárias preenchidas quando a composição infantil foi informada. */
  criancas06?: number | null;
  criancas712?: number | null;
  /** Pessoas que não são hóspedes e consomem no serviço (evento, visita). */
  visitantes?: number;
  /** Colaboradores em refeição — não entram na demanda de hóspedes. */
  funcionarios?: number;
  /** Participantes de evento contratado à parte. */
  eventos?: number;
};

/**
 * Parâmetros por serviço. `null` = ainda não parametrizado pelo hotel.
 *
 * `adesao` e `equivalenciaInfantil` são frações (0..1), não percentuais: o
 * banco guarda percentual para leitura humana, a conversão acontece na rota.
 */
export type ParametrosServico = {
  servico: ServicoAlimentacao;
  adesao: number | null;
  equivalenciaInfantil: number | null;
  equivalenciaInfantil06?: number | null;
  equivalenciaInfantil712?: number | null;
  /** Margem de segurança sobre a demanda (ex.: 0.05 = 5%). */
  margemSeguranca: number | null;
};

export type DemandaServico = {
  servico: ServicoAlimentacao;
  /** Pessoas reais que devem ser atendidas. */
  pessoas: number;
  adultos: number;
  criancas: number;
  criancas06: number | null;
  criancas712: number | null;
  visitantes: number;
  funcionarios: number;
  eventos: number;
  /** Base de produção: adultos + crianças × equivalência (+ visitantes/eventos). */
  adultosEquivalentes: number;
  /** Fator agregado legado ou fator médio das faixas etárias. */
  equivalenciaInfantil: number | null;
  equivalenciaInfantil06: number | null;
  equivalenciaInfantil712: number | null;
  adesao: number | null;
  margemSeguranca: number;
  /**
   * Demanda de atendimento (buffet/equipe). `null` quando não há adesão
   * parametrizada — nunca devolvemos um número inventado.
   */
  pessoasPrevistas: number | null;
  /** Demanda equivalente de produção. `null` pelo mesmo motivo. */
  equivalentesPrevistos: number | null;
  /** Explica ao operador o que falta para o número existir. */
  pendencias: string[];
};

function naoNegativo(valor: number, campo: string): number {
  if (!Number.isFinite(valor) || valor < 0) {
    throw new Error(`${campo} inválido: informe um número maior ou igual a zero`);
  }
  return valor;
}

function fracao(valor: number, campo: string): number {
  if (!Number.isFinite(valor) || valor < 0 || valor > 1) {
    throw new Error(`${campo} deve ficar entre 0 e 1`);
  }
  return valor;
}

function arredondar(valor: number, casas = 3): number {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
}

/**
 * Adultos equivalentes para produção.
 *
 * Exemplo da missão: 177 adultos + 32 crianças com equivalência de 50%
 * resultam em 193 adultos equivalentes — as 209 pessoas continuam existindo
 * para atendimento/assentos.
 */
export function calcularAdultosEquivalentes(
  ocupacao: OcupacaoBase,
  equivalenciaInfantil: number,
): { pessoas: number; adultosEquivalentes: number } {
  const adultos = naoNegativo(ocupacao.adultos, "adultos");
  const criancas = naoNegativo(ocupacao.criancas, "crianças");
  const visitantes = naoNegativo(ocupacao.visitantes ?? 0, "visitantes");
  const eventos = naoNegativo(ocupacao.eventos ?? 0, "eventos");
  const fator = fracao(equivalenciaInfantil, "equivalência infantil");

  return {
    pessoas: arredondar(adultos + criancas + visitantes + eventos, 3),
    adultosEquivalentes: arredondar(adultos + criancas * fator + visitantes + eventos, 3),
  };
}

/**
 * Demanda de um serviço a partir da ocupação e dos parâmetros do hotel.
 *
 * A margem de segurança incide sobre a demanda de atendimento e sobre a base
 * de produção. Ela NÃO altera o número de pessoas reais — o relatório precisa
 * continuar mostrando 209 pessoas, não 219.
 */
export function calcularDemandaServico(
  ocupacao: OcupacaoBase,
  parametros: ParametrosServico,
): DemandaServico {
  const adultos = naoNegativo(ocupacao.adultos, "adultos");
  const criancasLegado = naoNegativo(ocupacao.criancas, "crianças");
  const criancas06 = ocupacao.criancas06 == null ? null : naoNegativo(ocupacao.criancas06, "crianças de 0 a 6 anos");
  const criancas712 = ocupacao.criancas712 == null ? null : naoNegativo(ocupacao.criancas712, "crianças de 7 a 12 anos");
  const temFaixasEtarias = criancas06 !== null || criancas712 !== null;
  const totalCriancas = temFaixasEtarias
    ? (criancas06 ?? 0) + (criancas712 ?? 0)
    : criancasLegado;
  const visitantes = naoNegativo(ocupacao.visitantes ?? 0, "visitantes");
  const funcionarios = naoNegativo(ocupacao.funcionarios ?? 0, "funcionários");
  const eventos = naoNegativo(ocupacao.eventos ?? 0, "eventos");

  const pendencias: string[] = [];
  let baseEquivalenteConfigurada = true;
  let fatorMedio: number | null = null;
  let equivalenciaInfantil06: number | null = null;
  let equivalenciaInfantil712: number | null = null;
  let baseProducao = adultos + visitantes + eventos;

  if (temFaixasEtarias) {
    const fator06 = parametros.equivalenciaInfantil06 == null ? null : fracao(parametros.equivalenciaInfantil06, "equivalência infantil de 0 a 6 anos");
    const fator712 = parametros.equivalenciaInfantil712 == null ? null : fracao(parametros.equivalenciaInfantil712, "equivalência infantil de 7 a 12 anos");
    equivalenciaInfantil06 = fator06;
    equivalenciaInfantil712 = fator712;
    if ((criancas06 ?? 0) > 0 && fator06 === null) {
      baseEquivalenteConfigurada = false;
      pendencias.push("Equivalência de consumo para crianças de 0 a 6 anos não parametrizada.");
    } else {
      baseProducao += (criancas06 ?? 0) * (fator06 ?? 0);
    }
    if ((criancas712 ?? 0) > 0 && fator712 === null) {
      baseEquivalenteConfigurada = false;
      pendencias.push("Equivalência de consumo para crianças de 7 a 12 anos não parametrizada.");
    } else {
      baseProducao += (criancas712 ?? 0) * (fator712 ?? 0);
    }
    fatorMedio = totalCriancas > 0 && baseEquivalenteConfigurada
      ? (((criancas06 ?? 0) * (fator06 ?? 0) + (criancas712 ?? 0) * (fator712 ?? 0)) / totalCriancas)
      : null;
  } else if (totalCriancas > 0) {
    const fator = parametros.equivalenciaInfantil == null ? null : fracao(parametros.equivalenciaInfantil, "equivalência infantil");
    if (fator === null) {
      baseEquivalenteConfigurada = false;
      pendencias.push("Equivalência infantil não parametrizada para este serviço.");
    } else {
      baseProducao += totalCriancas * fator;
      fatorMedio = fator;
    }
  }

  let adesao: number | null = null;
  if (parametros.adesao === null || parametros.adesao === undefined) {
    pendencias.push("Adesão do serviço não parametrizada — demanda de atendimento não calculada.");
  } else {
    adesao = fracao(parametros.adesao, "adesão");
  }

  const margemSeguranca = parametros.margemSeguranca === null || parametros.margemSeguranca === undefined
    ? 0
    : fracao(parametros.margemSeguranca, "margem de segurança");

  const pessoas = arredondar(adultos + totalCriancas + visitantes + eventos, 3);
  const equipe = funcionarios;

  return {
    servico: parametros.servico,
    pessoas,
    adultos,
    criancas: totalCriancas,
    criancas06,
    criancas712,
    visitantes,
    funcionarios: equipe,
    eventos,
    adultosEquivalentes: arredondar(baseProducao, 3),
    equivalenciaInfantil: fatorMedio ?? (temFaixasEtarias ? null : parametros.equivalenciaInfantil),
    equivalenciaInfantil06,
    equivalenciaInfantil712,
    adesao,
    margemSeguranca,
    pessoasPrevistas: adesao === null
      ? null
      : arredondar((pessoas + equipe) * adesao * (1 + margemSeguranca), 3),
    equivalentesPrevistos: adesao === null || !baseEquivalenteConfigurada
      ? null
      : arredondar((baseProducao + equipe) * adesao * (1 + margemSeguranca), 3),
    pendencias,
  };
}

/**
 * Consolida um período de ocupação por serviço.
 *
 * Datas sem ocupação informada NÃO entram como zero: ficam registradas em
 * `diasSemDados`. Zero é uma informação confirmada (hotel fechado) e precisa
 * ser distinguível de "ninguém informou". Essa diferença muda a compra e a
 * escala; tratá-las igual é o erro que gera compra faltando.
 */
export function consolidarDemandaPeriodo(
  dias: Array<{ data: string; ocupacao: OcupacaoBase | null }>,
  parametros: ParametrosServico,
): {
  dias: Array<{ data: string; demanda: DemandaServico | null }>;
  diasSemDados: string[];
  demandaConfirmada: number;
  baseProducao: number;
} {
  const resultado: Array<{ data: string; demanda: DemandaServico | null }> = [];
  const diasSemDados: string[] = [];
  let pessoas = 0;
  let equivalentes = 0;

  for (const dia of dias) {
    if (!dia.ocupacao) {
      diasSemDados.push(dia.data);
      resultado.push({ data: dia.data, demanda: null });
      continue;
    }
    const demanda = calcularDemandaServico(dia.ocupacao, parametros);
    if (demanda.pessoasPrevistas !== null) pessoas += demanda.pessoasPrevistas;
    if (demanda.equivalentesPrevistos !== null) equivalentes += demanda.equivalentesPrevistos;
    resultado.push({ data: dia.data, demanda });
  }

  return {
    dias: resultado,
    diasSemDados,
    demandaConfirmada: arredondar(pessoas, 3),
    baseProducao: arredondar(equivalentes, 3),
  };
}


/** Distribui a demanda prevista entre as faixas conhecidas, sem inventar idades. */
export function composicaoPrevista(base: OcupacaoBase, demanda: DemandaServico, pessoas: number) {
  if (base.criancas06 == null || base.criancas712 == null) {
    return { adultosPrevistos: null, criancas06Previstas: null, criancas712Previstas: null,
      equivalentes: demanda.equivalentesPrevistos == null ? null : Math.min(pessoas, demanda.equivalentesPrevistos).toFixed(3) };
  }
  const pesos = [base.adultos + (base.visitantes ?? 0) + (base.eventos ?? 0) + (base.funcionarios ?? 0), base.criancas06, base.criancas712];
  const total = pesos.reduce((soma, valor) => soma + valor, 0);
  const quotas = total > 0 ? pesos.map(valor => pessoas * valor / total) : [pessoas, 0, 0];
  const inteiros = quotas.map(Math.floor);
  const ordem = quotas.map((quota, indice) => ({ indice, fracao: quota - Math.floor(quota) })).sort((a, b) => b.fracao - a.fracao);
  for (let restante = pessoas - inteiros.reduce((soma, valor) => soma + valor, 0), i = 0; restante > 0; restante--, i++) {
    const alvo = ordem[i % ordem.length]!.indice;
    inteiros[alvo] = inteiros[alvo]! + 1;
  }
  const [adultosPrevistos, criancas06Previstas, criancas712Previstas] = inteiros as [number, number, number];
  const eq = (criancas06Previstas > 0 && demanda.equivalenciaInfantil06 == null)
    || (criancas712Previstas > 0 && demanda.equivalenciaInfantil712 == null) ? null
    : adultosPrevistos + criancas06Previstas * (demanda.equivalenciaInfantil06 ?? 0) + criancas712Previstas * (demanda.equivalenciaInfantil712 ?? 0);
  return { adultosPrevistos, criancas06Previstas, criancas712Previstas, equivalentes: eq == null ? null : Math.min(pessoas, eq).toFixed(3) };
}
