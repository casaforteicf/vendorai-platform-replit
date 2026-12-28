/**
 * Parâmetros persistidos do restaurante (por tenant e por serviço).
 *
 * Cada parâmetro é uma chave versionada em `ab_parametros` (jsonb), com
 * histórico em `ab_parametros_historico`. O catálogo abaixo é a ÚNICA
 * definição de tipo/limite/default: a API valida por ele, a tela renderiza por
 * ele e o motor lê por ele. Chave desconhecida é recusada — parâmetro "solto"
 * vira número mágico sem dono.
 *
 * Defaults:
 *  - Equivalentes de produção e gramaturas usam os valores aprovados na missão
 *    (equivalência infantil 50%, 300 g de proteína e 150 g de acompanhamento).
 *  - Adesão NÃO tem default: cada serviço precisa ser confirmado pelo hotel.
 *    Presumir 100% é o caminho mais curto para produzir sobra.
 */

export type TipoParametro = "numero" | "texto" | "booleano";

export type DefinicaoParametro = {
  chave: string;
  grupo: "demanda" | "buffet" | "refeitorio" | "producao" | "cmv" | "desperdicio" | "equipe" | "horarios" | "operacao";
  tipo: TipoParametro;
  descricao: string;
  unidade?: string;
  min?: number;
  max?: number;
  /** Default quando o hotel ainda não configurou. `null` = não presumir. */
  padrao: number | string | boolean | null;
  /** Se aceita override por serviço (`servico` preenchido). */
  porServico: boolean;
};

export const DEFINICOES_PARAMETROS: readonly DefinicaoParametro[] = [
  {
    chave: "demanda.adesao",
    grupo: "demanda",
    tipo: "numero",
    descricao: "Percentual de adesão do serviço sobre as pessoas presentes",
    unidade: "%",
    min: 0,
    max: 100,
    padrao: null,
    porServico: true,
  },
  {
    chave: "demanda.equivalencia_infantil",
    grupo: "demanda",
    tipo: "numero",
    descricao: "Equivalência de consumo da criança em relação ao adulto",
    unidade: "%",
    min: 0,
    max: 100,
    padrao: 50,
    porServico: true,
  },
  {
    chave: "demanda.equivalencia_infantil_0_6",
    grupo: "demanda",
    tipo: "numero",
    descricao: "Consumo equivalente ao adulto para crianças de 0 a 6 anos",
    unidade: "%",
    min: 0,
    max: 100,
    padrao: 30,
    porServico: true,
  },
  {
    chave: "demanda.equivalencia_infantil_7_12",
    grupo: "demanda",
    tipo: "numero",
    descricao: "Consumo equivalente ao adulto para crianças de 7 a 12 anos",
    unidade: "%",
    min: 0,
    max: 100,
    padrao: 50,
    porServico: true,
  },
  {
    chave: "demanda.margem_seguranca",
    grupo: "demanda",
    tipo: "numero",
    descricao: "Margem de segurança aplicada sobre a demanda prevista",
    unidade: "%",
    min: 0,
    max: 50,
    padrao: 5,
    porServico: true,
  },
  {
    chave: "demanda.visitantes_padrao",
    grupo: "demanda",
    tipo: "numero",
    descricao: "Visitantes/eventuais esperados por dia quando não informados",
    unidade: "pessoas",
    min: 0,
    max: 10000,
    padrao: 0,
    porServico: false,
  },
  {
    chave: "demanda.funcionarios_refeicao",
    grupo: "demanda",
    tipo: "numero",
    descricao: "Colaboradores em refeição por dia quando não informados",
    unidade: "pessoas",
    min: 0,
    max: 10000,
    padrao: 0,
    porServico: false,
  },
  {
    chave: "demanda.aplicar_funcionarios",
    grupo: "demanda",
    tipo: "booleano",
    descricao: "Somar colaboradores à demanda dos serviços de hóspedes",
    padrao: false,
    porServico: true,
  },
  {
    chave: "buffet.gramatura.proteina",
    grupo: "buffet",
    tipo: "numero",
    descricao: "Gramatura pronta de proteína por adulto equivalente",
    unidade: "g",
    min: 0,
    max: 2000,
    padrao: 300,
    porServico: true,
  },
  {
    chave: "buffet.gramatura.acompanhamento",
    grupo: "buffet",
    tipo: "numero",
    descricao: "Gramatura pronta de acompanhamento por adulto equivalente",
    unidade: "g",
    min: 0,
    max: 2000,
    padrao: 150,
    porServico: true,
  },
  {
    chave: "buffet.gramatura.frios_embutidos",
    grupo: "buffet",
    tipo: "numero",
    descricao: "Gramatura de frios e embutidos por adulto equivalente",
    unidade: "g",
    min: 0,
    max: 2000,
    padrao: null,
    porServico: true,
  },
  {
    chave: "buffet.gramatura.sobremesas",
    grupo: "buffet",
    tipo: "numero",
    descricao: "Gramatura de doces e sobremesas por adulto equivalente",
    unidade: "g",
    min: 0,
    max: 2000,
    padrao: null,
    porServico: true,
  },
  {
    chave: "buffet.gramatura.cereais",
    grupo: "buffet",
    tipo: "numero",
    descricao: "Gramatura de cereais e grãos por adulto equivalente",
    unidade: "g",
    min: 0,
    max: 2000,
    padrao: null,
    porServico: true,
  },
  {
    chave: "buffet.gramatura.leguminosas",
    grupo: "buffet",
    tipo: "numero",
    descricao: "Gramatura de feijões e leguminosas por adulto equivalente",
    unidade: "g",
    min: 0,
    max: 2000,
    padrao: null,
    porServico: true,
  },
  {
    chave: "buffet.gramatura.massas",
    grupo: "buffet",
    tipo: "numero",
    descricao: "Gramatura de massas por adulto equivalente",
    unidade: "g",
    min: 0,
    max: 2000,
    padrao: null,
    porServico: true,
  },
  {
    chave: "buffet.gramatura.raizes_tuberculos",
    grupo: "buffet",
    tipo: "numero",
    descricao: "Gramatura de raízes e tubérculos por adulto equivalente",
    unidade: "g",
    min: 0,
    max: 2000,
    padrao: null,
    porServico: true,
  },
  {
    chave: "buffet.gramatura.hortalicas",
    grupo: "buffet",
    tipo: "numero",
    descricao: "Gramatura de legumes e hortaliças por adulto equivalente",
    unidade: "g",
    min: 0,
    max: 2000,
    padrao: null,
    porServico: true,
  },
  {
    chave: "buffet.gramatura.folhas",
    grupo: "buffet",
    tipo: "numero",
    descricao: "Gramatura de folhas e verduras por adulto equivalente",
    unidade: "g",
    min: 0,
    max: 2000,
    padrao: null,
    porServico: true,
  },
  {
    chave: "buffet.gramatura.frutas",
    grupo: "buffet",
    tipo: "numero",
    descricao: "Gramatura de frutas por adulto equivalente",
    unidade: "g",
    min: 0,
    max: 2000,
    padrao: null,
    porServico: true,
  },
  {
    chave: "buffet.gramatura.laticinios_ovos",
    grupo: "buffet",
    tipo: "numero",
    descricao: "Gramatura de laticínios e ovos por adulto equivalente",
    unidade: "g",
    min: 0,
    max: 2000,
    padrao: null,
    porServico: true,
  },
  {
    chave: "buffet.tolerancia_percentual",
    grupo: "buffet",
    tipo: "numero",
    descricao: "Tolerância na soma dos percentuais das posições do buffet",
    unidade: "p.p.",
    min: 0,
    max: 5,
    padrao: 0.01,
    porServico: false,
  },
  {
    chave: "buffet.gramatura.salada",
    grupo: "buffet",
    tipo: "numero",
    descricao: "Gramatura pronta de salada (todas as saladas somadas) por adulto equivalente",
    unidade: "g",
    min: 0,
    max: 1000,
    padrao: 60,
    porServico: true,
  },
  {
    chave: "refeitorio.gramatura.proteina",
    grupo: "refeitorio",
    tipo: "numero",
    descricao: "Gramatura pronta de proteína do refeitório por colaborador",
    unidade: "g",
    min: 0,
    max: 1000,
    padrao: 150,
    porServico: false,
  },
  {
    chave: "refeitorio.gramatura.acompanhamento",
    grupo: "refeitorio",
    tipo: "numero",
    descricao: "Gramatura pronta de acompanhamento do refeitório por colaborador",
    unidade: "g",
    min: 0,
    max: 1000,
    padrao: 100,
    porServico: false,
  },
  {
    chave: "refeitorio.gramatura.salada",
    grupo: "refeitorio",
    tipo: "numero",
    descricao: "Gramatura pronta de salada do refeitório por colaborador",
    unidade: "g",
    min: 0,
    max: 1000,
    padrao: 30,
    porServico: false,
  },
  {
    chave: "cmv.meta_percentual",
    grupo: "cmv",
    tipo: "numero",
    descricao: "Meta de CMV do restaurante",
    unidade: "%",
    min: 0,
    max: 100,
    padrao: 35,
    porServico: false,
  },
  {
    chave: "cmv.alerta_desvio_percentual",
    grupo: "cmv",
    tipo: "numero",
    descricao: "Desvio a partir do qual o CMV gera alerta crítico",
    unidade: "p.p.",
    min: 0,
    max: 50,
    padrao: 5,
    porServico: false,
  },
  {
    chave: "desperdicio.meta_kg",
    grupo: "desperdicio",
    tipo: "numero",
    descricao: "Meta de sobra por período (kg)",
    unidade: "kg",
    min: 0,
    max: 1_000_000,
    padrao: null,
    porServico: false,
  },
  {
    chave: "desperdicio.meta_custo",
    grupo: "desperdicio",
    tipo: "numero",
    descricao: "Meta de custo de sobra por período (R$)",
    unidade: "R$",
    min: 0,
    max: 100_000_000,
    padrao: null,
    porServico: false,
  },
  {
    chave: "desperdicio.dias_vencimento_alerta",
    grupo: "desperdicio",
    tipo: "numero",
    descricao: "Antecedência de alerta de vencimento",
    unidade: "dias",
    min: 0,
    max: 90,
    padrao: 3,
    porServico: false,
  },
  {
    chave: "producao.margem_seguranca_producao",
    grupo: "producao",
    tipo: "numero",
    descricao: "Margem extra aplicada à quantidade de produção",
    unidade: "%",
    min: 0,
    max: 50,
    padrao: 0,
    porServico: true,
  },
  {
    chave: "producao.horario_servico",
    grupo: "producao",
    tipo: "texto",
    descricao: "Horário em que o serviço deve estar pronto (HH:mm)",
    padrao: null,
    porServico: true,
  },
  {
    chave: "producao.janela_inicio",
    grupo: "producao",
    tipo: "texto",
    descricao: "Início da janela operacional da cozinha (HH:mm)",
    padrao: "06:00",
    porServico: false,
  },
  {
    chave: "producao.janela_fim",
    grupo: "producao",
    tipo: "texto",
    descricao: "Fim da janela operacional da cozinha (HH:mm)",
    padrao: "23:00",
    porServico: false,
  },
  {
    chave: "producao.duracao_padrao_min",
    grupo: "producao",
    tipo: "numero",
    descricao: "Duração padrão de produção usada quando a ficha não tem etapas estruturadas",
    unidade: "min",
    min: 5,
    max: 1440,
    padrao: 90,
    porServico: true,
  },
  {
    chave: "producao.antecedencia_buffet_min",
    grupo: "producao",
    tipo: "numero",
    descricao: "Minutos antes do serviço em que a montagem do buffet precisa começar",
    unidade: "min",
    min: 0,
    max: 720,
    padrao: 30,
    porServico: true,
  },
  {
    chave: "equipe.fator_complexidade",
    grupo: "equipe",
    tipo: "numero",
    descricao: "Fator de complexidade do cardápio no dimensionamento de equipe",
    min: 1,
    max: 3,
    padrao: 1,
    porServico: true,
  },
  {
    chave: "equipe.horas_por_turno",
    grupo: "equipe",
    tipo: "numero",
    descricao: "Horas efetivas por turno de trabalho",
    unidade: "h",
    min: 1,
    max: 12,
    padrao: 8,
    porServico: false,
  },
  {
    chave: "equipe.folga_dominical",
    grupo: "equipe",
    tipo: "booleano",
    descricao: "Exigir folga dominical conforme política aprovada",
    padrao: true,
    porServico: false,
  },
  {
    chave: "operacao.moeda",
    grupo: "operacao",
    tipo: "texto",
    descricao: "Moeda dos indicadores financeiros",
    padrao: "BRL",
    porServico: false,
  },
  {
    chave: "operacao.fuso_horario",
    grupo: "operacao",
    tipo: "texto",
    descricao: "Fuso do hotel para programação e fechamento diário",
    padrao: "America/Sao_Paulo",
    porServico: false,
  },
  {
    chave: "operacao.bloquear_ficha_incompleta",
    grupo: "operacao",
    tipo: "booleano",
    descricao: "Impedir compra automática a partir de ficha incompleta",
    padrao: true,
    porServico: false,
  },
] as const;

const POR_CHAVE = new Map(DEFINICOES_PARAMETROS.map((item) => [item.chave, item]));

export function definicaoParametro(chave: string): DefinicaoParametro | undefined {
  const interna = /^demanda\.(funcionarios_refeicao|marmitas_jantar)(?:\.(\d{4}-\d{2}-\d{2}))?$/.exec(chave);
  if (interna && (interna[2] || interna[1] === "marmitas_jantar")) {
    if (interna[2]) {
      const d = new Date(interna[2]+"T12:00:00Z");
      if (!Number.isFinite(d.valueOf()) || d.toISOString().slice(0,10)!==interna[2]) return undefined;
    }
    return {...POR_CHAVE.get("demanda.funcionarios_refeicao")!,chave,padrao:null,descricao:"Refeições internas"};
  }
  return POR_CHAVE.get(chave);
}

export type LinhaParametro = {
  chave: string;
  servico: string | null;
  valor: unknown;
};

export type ConfiguracaoRestaurante = {
  valores: Record<string, number | string | boolean | null>;
  porServico: Record<string, Record<string, number | string | boolean | null>>;
  pendencias: string[];
};

function normalizarValor(definicao: DefinicaoParametro, bruto: unknown): number | string | boolean {
  if (definicao.tipo === "booleano") {
    if (typeof bruto === "boolean") return bruto;
    throw new Error(`${definicao.chave} precisa ser booleano`);
  }
  if (definicao.tipo === "texto") {
    if (typeof bruto !== "string" || bruto.trim() === "") throw new Error(`${definicao.chave} precisa ser texto não vazio`);
    return bruto.trim();
  }
  if (/^demanda\.(funcionarios_refeicao|marmitas_jantar)(\.|$)/.test(definicao.chave)) {
    if (bruto === "padrao" && /\.\d{4}-/.test(definicao.chave)) return bruto;
    if ((typeof bruto!=="number" && !(typeof bruto==="string" && /^\d+$/.test(bruto))) || !Number.isInteger(Number(bruto))) throw new Error("Informe uma quantidade inteira");
  }
  const numero = typeof bruto === "number" ? bruto : Number(bruto);
  if (!Number.isFinite(numero)) throw new Error(`${definicao.chave} precisa ser numérico`);
  if (definicao.min !== undefined && numero < definicao.min) throw new Error(`${definicao.chave} não pode ser menor que ${definicao.min}`);
  if (definicao.max !== undefined && numero > definicao.max) throw new Error(`${definicao.chave} não pode ser maior que ${definicao.max}`);
  return numero;
}

/** Valida e normaliza o valor de um parâmetro antes de gravar. */
export function validarParametro(chave: string, valor: unknown): { definicao: DefinicaoParametro; valor: number | string | boolean } {
  const definicao = definicaoParametro(chave);
  if (!definicao) throw new Error(`Parâmetro desconhecido: ${chave}`);
  return { definicao, valor: normalizarValor(definicao, valor) };
}

/**
 * Consolida linhas do banco em configuração tipada.
 * Override por serviço vence o valor do tenant; sem nada, vale o default.
 */
export function consolidarConfiguracao(linhas: LinhaParametro[]): ConfiguracaoRestaurante {
  const valores: ConfiguracaoRestaurante["valores"] = {};
  const porServico: ConfiguracaoRestaurante["porServico"] = {};
  const pendencias: string[] = [];

  for (const definicao of DEFINICOES_PARAMETROS) valores[definicao.chave] = definicao.padrao;

  for (const linha of linhas) {
    const definicao = definicaoParametro(linha.chave);
    if (!definicao) {
      pendencias.push(`Parâmetro fora do catálogo ignorado: ${linha.chave}`);
      continue;
    }
    let valor: number | string | boolean;
    try {
      valor = normalizarValor(definicao, linha.valor);
    } catch (erro) {
      pendencias.push((erro as Error).message);
      continue;
    }
    if (linha.servico) {
      porServico[linha.servico] = { ...(porServico[linha.servico] ?? {}), [linha.chave]: valor };
    } else {
      valores[linha.chave] = valor;
    }
  }

  for (const definicao of DEFINICOES_PARAMETROS) {
    if (definicao.padrao === null && valores[definicao.chave] === null) {
      pendencias.push(`${definicao.chave} não configurado`);
    }
  }

  if (!linhas.some(l=>l.chave==="demanda.funcionarios_refeicao" && !l.servico))
    valores["demanda.funcionarios_refeicao"]=null;
  return { valores, porServico, pendencias };
}

/** Valor efetivo de um parâmetro, considerando override do serviço. */
export function valorParametro(
  configuracao: ConfiguracaoRestaurante,
  chave: string,
  servico?: string | null,
): number | string | boolean | null {
  if (servico && configuracao.porServico[servico] && chave in configuracao.porServico[servico]!) {
    return configuracao.porServico[servico]![chave] ?? null;
  }
  return configuracao.valores[chave] ?? null;
}

export function numeroParametro(
  configuracao: ConfiguracaoRestaurante,
  chave: string,
  servico?: string | null,
): number | null {
  const valor = valorParametro(configuracao, chave, servico);
  if (valor === null || typeof valor === "boolean") return null;
  const numero = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(numero) ? numero : null;
}

export function booleanoParametro(
  configuracao: ConfiguracaoRestaurante,
  chave: string,
  servico?: string | null,
): boolean {
  const valor = valorParametro(configuracao, chave, servico);
  return valor === true || valor === "true";
}

/** Converte percentual do banco (0..100) para fração (0..1). */
export function percentualParaFracao(valor: number | null): number | null {
  return valor === null ? null : valor / 100;
}
