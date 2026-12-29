/**
 * Quantitativo do cardápio semanal — A&B.
 *
 * Função PURA. Transforma o modelo fixo (itens × dia) + a ocupação do dia em
 * quantidade a produzir por prato, usando a gramatura aprovada do grupo e o
 * percentual de cada item.
 *
 * As duas semânticas de cardápio que a planilha do hotel mistura na mesma
 * coluna "%" e que aqui são SEPARADAS:
 *
 *  1. `porcentagem` — fatia do grupo. 300 g de proteína por adulto equivalente
 *     distribuídos entre gado, frango, peixe… A soma do grupo precisa fechar
 *     100%; quando não fecha, o cálculo continua sendo feito (o operador está
 *     editando), mas o desvio aparece como aviso — nunca é corrigido sozinho.
 *  2. `quantidadePorPax` — unidades por hóspede (confeitaria: 0,6 pão de queijo
 *     por pessoa). Não entra em rateio de gramatura.
 *
 * Item sem nenhuma das duas coisas não gera número inventado: fica pendente.
 *
 * 3. `comprado` — o item chega pronto do fornecedor e não tem ficha técnica de
 *    produção. Ele continua no cardápio e é dimensionado pela porção por
 *    hóspede (quantos comprar), mas fica em grupo próprio: não entra no rateio
 *    de gramatura nem no briefing da cozinha.
 */

import { classificarPorNome, normalizarNome } from "./categorias-insumo.js";

export const GRUPOS_QUANTITATIVO = [
  "proteina",
  "frios_embutidos",
  "sobremesas",
  "cereais",
  "leguminosas",
  "massas",
  "raizes_tuberculos",
  "hortalicas",
  "folhas",
  "frutas",
  "laticinios_ovos",
  "acompanhamento",
  "salada",
  "refeitorio_proteina",
  "refeitorio_acompanhamento",
  "refeitorio_salada",
  "porcao_por_pax",
  "comprado",
  "sem_gramatura",
] as const;

export type GrupoQuantitativo = (typeof GRUPOS_QUANTITATIVO)[number];

export const ROTULO_GRUPO: Record<GrupoQuantitativo, string> = {
  proteina: "Proteínas",
  frios_embutidos: "Frios e embutidos",
  sobremesas: "Doces e sobremesas",
  cereais: "Cereais e grãos",
  leguminosas: "Feijões e leguminosas",
  massas: "Massas e massas recheadas",
  raizes_tuberculos: "Raízes e tubérculos",
  hortalicas: "Legumes e hortaliças",
  folhas: "Folhas e verduras",
  frutas: "Frutas",
  laticinios_ovos: "Laticínios e ovos",
  acompanhamento: "Acompanhamento (buffet)",
  salada: "Salada",
  refeitorio_proteina: "Proteína (refeitório)",
  refeitorio_acompanhamento: "Acompanhamento (refeitório)",
  refeitorio_salada: "Salada (refeitório)",
  porcao_por_pax: "Porção por hóspede",
  comprado: "Comprado de fornecedor",
  sem_gramatura: "Sem gramatura",
};

/** Grupos que dividem a gramatura entre os itens por percentual. */
const GRUPOS_RATEADOS: GrupoQuantitativo[] = [
  "proteina",
  "frios_embutidos",
  "sobremesas",
  "cereais",
  "leguminosas",
  "massas",
  "raizes_tuberculos",
  "hortalicas",
  "folhas",
  "frutas",
  "laticinios_ovos",
  "acompanhamento",
  "salada",
  "refeitorio_proteina",
  "refeitorio_acompanhamento",
  "refeitorio_salada",
];

export interface ItemModeloQuantitativo {
  id: string;
  secao: string;
  posicao: string | null;
  tipo: string;
  diaSemana: number | null;
  item: string;
  porcentagem: number | null;
  quantidadePorPax: number | null;
  medida: string | null;
  ativo?: boolean;
  /** Comprado pronto do fornecedor: sem ficha de produção. */
  comprado?: boolean | null;
}

export interface GramaturasModelo {
  proteina: number;
  friosEmbutidos: number | null;
  sobremesas: number | null;
  cereais: number | null;
  leguminosas: number | null;
  massas: number | null;
  raizesTuberculos: number | null;
  hortalicas: number | null;
  folhas: number | null;
  frutas: number | null;
  laticiniosOvos: number | null;
  acompanhamento: number;
  salada: number;
  refeitorioProteina: number;
  refeitorioAcompanhamento: number;
  refeitorioSalada: number;
}

export const GRAMATURAS_PADRAO: GramaturasModelo = {
  // valores aprovados na missão e usados na planilha do hotel
  proteina: 300,
  friosEmbutidos: null,
  sobremesas: null,
  cereais: null,
  leguminosas: null,
  massas: null,
  raizesTuberculos: null,
  hortalicas: null,
  folhas: null,
  frutas: null,
  laticiniosOvos: null,
  acompanhamento: 150,
  salada: 60,
  refeitorioProteina: 150,
  refeitorioAcompanhamento: 100,
  refeitorioSalada: 30,
};

export interface OcupacaoDia {
  adultos?: number | null;
  criancas?: number | null;
  previsaoAdultos?: number | null;
  previsaoCriancas?: number | null;
  criancas06?: number | null;
  criancas712?: number | null;
  visitantes?: number | null;
  funcionarios?: number | null;
  eventos?: number | null;
  dayUse?: number | null;
  passantes?: number | null;
  jantarExtra?: number | null;
  funcionariosNoite?: number | null;
  tematicoManha?: number | null;
  tematicoTarde?: number | null;
}

export interface EntradaDemanda {
  adultos: number;
  criancas: number;
  criancas06?: number | null;
  criancas712?: number | null;
  visitantes: number;
  funcionarios: number;
}

/**
 * Quem entra na conta de cada serviço — mesma regra do briefing automático.
 * Devolve `null` quando não há dado: ausência de ocupação não pode virar zero
 * silencioso (produção zero num dia cheio).
 */
export function entradaDemandaDoServico(ocupacao: OcupacaoDia | undefined, servico: string,
  config?: {valores:Record<string,unknown>}, data?:string): EntradaDemanda | null {
  if (servico==="refeitorio" || servico==="refeitorio_noite") {
    const noite=servico==="refeitorio_noite";
    const chave=noite?"demanda.marmitas_jantar":"demanda.funcionarios_refeicao";
    const excecao=config?.valores[chave+"."+data];
    const padrao=config?.valores[chave];
    const funcionarios=typeof excecao==="number"?excecao:typeof padrao==="number"?padrao:
      noite?ocupacao?.funcionariosNoite:ocupacao?.funcionarios;
    return funcionarios==null?null:{adultos:0,criancas:0,visitantes:0,funcionarios};
  }
  if (!ocupacao) return null;
  const adultos = ocupacao.adultos ?? ocupacao.previsaoAdultos ?? null;
  const criancas = ocupacao.criancas ?? ocupacao.previsaoCriancas ?? null;
  const criancas06 = ocupacao.criancas06 ?? null;
  const criancas712 = ocupacao.criancas712 ?? null;


  const tematicoManha = ocupacao.tematicoManha ?? null;
  const tematicoTarde = ocupacao.tematicoTarde ?? null;

  if (servico === "evento") {
    return ocupacao.eventos == null ? null : { adultos: 0, criancas: 0, visitantes: ocupacao.eventos, funcionarios: 0 };
  }
  if (servico === "lanche_manha" && tematicoManha !== null) {
    return { adultos: 0, criancas: 0, visitantes: tematicoManha, funcionarios: 0 };
  }
  if (servico === "lanche_tarde" && tematicoTarde !== null) {
    return { adultos: 0, criancas: 0, visitantes: tematicoTarde, funcionarios: 0 };
  }
  if (adultos === null && criancas === null) return null;
  const dayUse = ocupacao.dayUse ?? 0;
  const passantes = ocupacao.passantes ?? 0;
  const jantarExtra = ocupacao.jantarExtra ?? 0;
  const visitantes = servico === "almoco"
    ? dayUse + passantes
    : servico === "jantar"
      ? jantarExtra + passantes
      : 0;
  return { adultos: adultos ?? 0, criancas: criancas ?? 0, criancas06, criancas712, visitantes, funcionarios: 0 };
}

const TIPO_PROTEINA = /gado|carne|frango|peixe|su[ií]no|cordeiro|prote[ií]na/i;

function numeroPosicao(posicao: string | null): number | null {
  if (!posicao) return null;
  const achado = posicao.match(/^\d+$/);
  return achado ? Number(achado[0]) : null;
}

const GRUPO_POR_TIPO_MANUAL: Record<string, GrupoQuantitativo> = {
  "proteina": "proteina",
  "proteinas": "proteina",
  "frios e embutidos": "frios_embutidos",
  "sobremesas": "sobremesas",
  "doces e sobremesas": "sobremesas",
  "cereais e graos": "cereais",
  "graos": "cereais",
  "leguminosas": "leguminosas",
  "feijoes e leguminosas": "leguminosas",
  "massas": "massas",
  "massas tortilhas e massas recheadas": "massas",
  "raizes e tuberculos": "raizes_tuberculos",
  "legumes e hortalicas": "hortalicas",
  "folhas": "folhas",
  "folhas e verduras": "folhas",
  "frutas": "frutas",
  "laticinios e ovos": "laticinios_ovos",
  "acompanhamentos": "acompanhamento",
  "saladas": "salada",
  "acompanhamento": "acompanhamento",
  "salada": "salada",
};

function grupoPelaClassificacao(texto: string): GrupoQuantitativo | null {
  const classificacao = classificarPorNome(texto);
  if (!classificacao) return null;
  switch (classificacao.categoria) {
    case "Proteína": return "proteina";
    case "Frios e embutidos": return "frios_embutidos";
    case "Doces e sobremesas": return "sobremesas";
    case "Cereais e grãos": return "cereais";
    case "Leguminosas": return "leguminosas";
    case "Massas e farináceos": return "massas";
    case "Verduras e legumes":
      if (/raiz|tuberculo/i.test(classificacao.subcategoria)) return "raizes_tuberculos";
      if (/folha|erva/i.test(classificacao.subcategoria)) return "folhas";
      return "hortalicas";
    case "Frutas": return "frutas";
    case "Laticínios e ovos": return "laticinios_ovos";
    case "Saladas": return "salada";
    case "Guarnições": return "acompanhamento";
    default: return null;
  }
}

/**
 * Classifica primeiro pelo alimento identificado no nome/tipo do cardápio.
 * Quando não há correspondência, preserva a regra legada de posição como
 * fallback. O tipo pode trazer uma correção manual, por exemplo "Leguminosas".
 */
export function grupoDoItem(item: Pick<ItemModeloQuantitativo, "secao" | "posicao" | "tipo" | "quantidadePorPax" | "comprado"> & {item?:string}): GrupoQuantitativo {
  if (item.comprado) return "comprado";
  if (item.quantidadePorPax !== null && item.quantidadePorPax !== undefined) return "porcao_por_pax";
  if (item.secao === "refeitorio") {
    if (/salada/i.test(item.tipo)) return "refeitorio_salada";
    if (/prote/i.test(item.tipo)) return "refeitorio_proteina";
    return "refeitorio_acompanhamento";
  }

  const tipoManual = GRUPO_POR_TIPO_MANUAL[normalizarNome(item.tipo ?? "")];
  if (tipoManual) return tipoManual;

  if (item.secao === "saladas") return "salada";
  if (item.secao === "churrasco") return "sem_gramatura";

  const texto = `${item.tipo ?? ""} ${item.item ?? ""}`;
  const classificado = grupoPelaClassificacao(texto);
  if (classificado) return classificado;
  if (TIPO_PROTEINA.test(texto)) return "proteina";

  const posicao = numeroPosicao(item.posicao);
  if (posicao !== null) {
    if (posicao >= 1 && posicao <= 5) return "proteina";
    if (posicao >= 6 && posicao <= 18) return "acompanhamento";
    return "sem_gramatura";
  }
  return "acompanhamento";
}

export function gramaturaDoGrupo(grupo: GrupoQuantitativo, gramaturas: GramaturasModelo): number | null {
  switch (grupo) {
    case "proteina":
      return gramaturas.proteina;
    case "frios_embutidos":
      return gramaturas.friosEmbutidos;
    case "sobremesas":
      return gramaturas.sobremesas;
    case "cereais":
      return gramaturas.cereais;
    case "leguminosas":
      return gramaturas.leguminosas;
    case "massas":
      return gramaturas.massas;
    case "raizes_tuberculos":
      return gramaturas.raizesTuberculos;
    case "hortalicas":
      return gramaturas.hortalicas;
    case "folhas":
      return gramaturas.folhas;
    case "frutas":
      return gramaturas.frutas;
    case "laticinios_ovos":
      return gramaturas.laticiniosOvos;
    case "acompanhamento":
      return gramaturas.acompanhamento;
    case "salada":
      return gramaturas.salada;
    case "refeitorio_proteina":
      return gramaturas.refeitorioProteina;
    case "refeitorio_acompanhamento":
      return gramaturas.refeitorioAcompanhamento;
    case "refeitorio_salada":
      return gramaturas.refeitorioSalada;
    default:
      return null;
  }
}

function arredondar(valor: number, casas = 3): number {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
}

export interface ItemCalculado {
  matrizItemId: string;
  item: string;
  secao: string;
  posicao: string | null;
  diaSemana: number | null;
  grupo: GrupoQuantitativo;
  porcentagem: number | null;
  quantidadePorPax: number | null;
  gramaturaG: number | null;
  base: number;
  /** Quantidade na unidade operacional (g, unidade, fatia…). */
  quantidade: number;
  /** Somente quando a medida é de peso — permite somar entre itens. */
  quantidadeG: number | null;
  medida: string;
  pendencias: string[];
}

export interface ResultadoQuantitativo {
  diaSemana: number;
  pax: { hospedes: number; refeitorio: number };
  itens: ItemCalculado[];
  grupos: Array<{
    grupo: GrupoQuantitativo;
    gramatura: number | null;
    base: number;
    percentualTotal: number;
    totalG: number;
  }>;
  totais: { gramas: number; porGrupo: Record<string, number> };
  avisos: string[];
}

/**
 * Calcula o quantitativo de UM dia do modelo.
 *
 * Itens de churrasco e saladas têm `diaSemana` nulo e valem para todos os dias;
 * os demais entram só no dia correspondente.
 */
export function calcularQuantitativo(entrada: {
  itens: ItemModeloQuantitativo[];
  diaSemana: number;
  paxHospedes: number;
  paxRefeitorio: number;
  gramaturas?: Partial<GramaturasModelo>;
  toleranciaPercentual?: number;
}): ResultadoQuantitativo {
  const gramaturas: GramaturasModelo = { ...GRAMATURAS_PADRAO, ...entrada.gramaturas };
  const tolerancia = entrada.toleranciaPercentual ?? 0.01;
  const avisos: string[] = [];
  const itens: ItemCalculado[] = [];

  if (entrada.paxHospedes <= 0 && entrada.paxRefeitorio <= 0) {
    avisos.push("Sem ocupação para o dia: nenhuma quantidade calculada.");
  }

  // O driver devolve `numeric` como STRING. Sem normalizar aqui, `soma + pct`
  // vira concatenação de texto e o percentual do grupo sai NaN (null no JSON).
  const numeroOuNulo = (valor: number | string | null | undefined): number | null => {
    if (valor === null || valor === undefined || valor === "") return null;
    const numero = typeof valor === "number" ? valor : Number(valor);
    return Number.isFinite(numero) ? numero : null;
  };

  const doDia = entrada.itens
    .filter((item) => item.ativo !== false && (item.diaSemana === null || item.diaSemana === entrada.diaSemana))
    .map((item) => ({
      ...item,
      porcentagem: numeroOuNulo(item.porcentagem),
      quantidadePorPax: numeroOuNulo(item.quantidadePorPax),
    }));

  const porGrupo = new Map<GrupoQuantitativo, { total: number; base: number; gramatura: number | null }>();

  for (const item of doDia) {
    const grupo = grupoDoItem(item);
    const base = item.secao === "refeitorio" ? entrada.paxRefeitorio : entrada.paxHospedes;

    const pendencias: string[] = [];

    if (grupo === "sem_gramatura") {
      itens.push({
        matrizItemId: item.id,
        item: item.item,
        secao: item.secao,
        posicao: item.posicao,
        diaSemana: item.diaSemana,
        grupo,
        porcentagem: item.porcentagem,
        quantidadePorPax: item.quantidadePorPax,
        gramaturaG: null,
        base,
        quantidade: 0,
        quantidadeG: null,
        medida: item.medida ?? "g",
        pendencias: ["Posição sem gramatura: quantidade fica pendente de definição."],
      });
      continue;
    }

    if (grupo === "comprado") {
      // Não há produção: a quantidade é o que se COMPRA. A porção por hóspede
      // é a única medida que faz sentido; sem ela, comprar seria chute.
      const qpp = item.quantidadePorPax ?? null;
      const medida = item.medida ?? "unidade";
      const quantidade = qpp === null ? 0 : arredondar(base * qpp, 3);
      const quantidadeG = qpp === null
        ? null
        : medida === "kg" ? arredondar(quantidade * 1000, 3) : medida === "g" ? quantidade : null;
      if (qpp === null || qpp <= 0) {
        pendencias.push("Comprado de fornecedor: informe a quantidade por hóspede para dimensionar a compra.");
      }
      itens.push({
        matrizItemId: item.id,
        item: item.item,
        secao: item.secao,
        posicao: item.posicao,
        diaSemana: item.diaSemana,
        grupo,
        porcentagem: null,
        quantidadePorPax: qpp,
        gramaturaG: null,
        base,
        quantidade,
        quantidadeG,
        medida,
        pendencias,
      });
      continue;
    }

    if (grupo === "porcao_por_pax") {
      const qpp = item.quantidadePorPax ?? 0;
      const medida = item.medida ?? "unidade";
      const quantidade = arredondar(base * qpp, 3);
      const quantidadeG = medida === "kg" ? arredondar(quantidade * 1000, 3) : medida === "g" ? quantidade : null;
      if (qpp <= 0) pendencias.push("Porção por hóspede não informada.");
      itens.push({
        matrizItemId: item.id,
        item: item.item,
        secao: item.secao,
        posicao: item.posicao,
        diaSemana: item.diaSemana,
        grupo,
        porcentagem: null,
        quantidadePorPax: item.quantidadePorPax,
        gramaturaG: null,
        base,
        quantidade,
        quantidadeG,
        medida,
        pendencias,
      });
      continue;
    }

    const gramatura = gramaturaDoGrupo(grupo, gramaturas);
    const atual = porGrupo.get(grupo) ?? { total: 0, base, gramatura };
    if (item.porcentagem === null || item.porcentagem === undefined) {
      pendencias.push("Percentual não informado — item não entra no quantitativo.");
      itens.push({
        matrizItemId: item.id,
        item: item.item,
        secao: item.secao,
        posicao: item.posicao,
        diaSemana: item.diaSemana,
        grupo,
        porcentagem: null,
        quantidadePorPax: null,
        gramaturaG: gramatura,
        base,
        quantidade: 0,
        quantidadeG: 0,
        medida: "g",
        pendencias,
      });
      continue;
    }

    const totalGrupoG = arredondar(base * (gramatura ?? 0), 3);
    const quantidadeG = gramatura === null ? 0 : arredondar((totalGrupoG * item.porcentagem) / 100, 3);
    if (gramatura === null) pendencias.push(`Gramatura por pessoa de ${ROTULO_GRUPO[grupo]} não configurada.`);
    atual.total += item.porcentagem;
    porGrupo.set(grupo, atual);

    itens.push({
      matrizItemId: item.id,
      item: item.item,
      secao: item.secao,
      posicao: item.posicao,
      diaSemana: item.diaSemana,
      grupo,
      porcentagem: item.porcentagem,
      quantidadePorPax: null,
      gramaturaG: gramatura,
      base,
      quantidade: quantidadeG,
      quantidadeG,
      medida: "g",
      pendencias,
    });
  }

  const grupos: ResultadoQuantitativo["grupos"] = [];
  for (const grupo of GRUPOS_RATEADOS) {
    const calculados = itens.filter((item) => item.grupo === grupo);
    if (calculados.length === 0) continue;
    const gramatura = gramaturaDoGrupo(grupo, gramaturas);
    const base = calculados[0]!.base;
    const percentualTotal = arredondar(calculados.reduce((soma, item) => soma + (item.porcentagem ?? 0), 0), 4);
    const totalG = arredondar(calculados.reduce((soma, item) => soma + (item.quantidadeG ?? 0), 0), 3);
    grupos.push({ grupo, gramatura, base, percentualTotal, totalG });

    // Não bloqueia: o operador está editando. Mas o desvio precisa ser visível,
    // porque percentual que soma 147% produz 47% a mais do que a gramatura diz.
    if (gramatura === null) {
      avisos.push(`${ROTULO_GRUPO[grupo]}: configure a gramatura por pessoa antes de gerar produção e compras.`);
    }
    if (calculados.some((item) => item.porcentagem !== null) && Math.abs(percentualTotal - 100) > tolerancia) {
      avisos.push(
        `${ROTULO_GRUPO[grupo]}: os percentuais somam ${arredondar(percentualTotal, 2)}% (o esperado é 100%).`,
      );
    }
  }

  const gramas = arredondar(itens.reduce((soma, item) => soma + (item.quantidadeG ?? 0), 0), 3);
  const porGrupoTotais: Record<string, number> = {};
  for (const grupo of grupos) porGrupoTotais[grupo.grupo] = grupo.totalG;

  return {
    diaSemana: entrada.diaSemana,
    pax: { hospedes: entrada.paxHospedes, refeitorio: entrada.paxRefeitorio },
    itens,
    grupos,
    totais: { gramas, porGrupo: porGrupoTotais },
    avisos,
  };
}

/** Dia ISO 1..7 (segunda..domingo) de uma data `YYYY-MM-DD`. */
export function diaSemanaISO(data: string): number {
  return new Date(`${data}T12:00:00Z`).getUTCDay() || 7;
}
