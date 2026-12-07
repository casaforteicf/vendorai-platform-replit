/**
 * Sugestão de percentual a partir da sobra pesada — A&B.
 *
 * Função PURA e determinística. Não é "IA que adivinha": é a conta fechada
 * entre o que foi produzido, o que foi pesado como sobra e quantas pessoas
 * realmente comeram.
 *
 *   consumido   = produzido − sobra
 *   consumo/pax = consumido / pax REAL
 *   % observado = consumo/pax ÷ gramatura do grupo × 100
 *   % novo      = % atual + k × (% observado − % atual)
 *
 * Três regras que impedem o ajuste de virar ruído:
 *
 *  1. **Pax realizado, nunca previsto.** Ocupação baixa aumenta a sobra sem o
 *     percentual estar errado. Normalizar pelo previsto cortaria o cardápio em
 *     dia fraco e passaria fome no dia cheio.
 *  2. **Sobra impossível é descartada.** Sobra maior que o produzido (balança
 *     errada, item misturado, sobra de outro dia) não entra na média.
 *  3. **Sem amostra mínima, não há sugestão.** Duas ocorrências não fazem
 *     padrão; o resultado fica "dados insuficientes" em vez de um palpite.
 *
 * A sugestão NUNCA é aplicada sozinha: quem aplica é o operador, e a variação
 * é limitada a ±30% do percentual atual para não transformar uma semana atípica
 * em mudança estrutural do modelo.
 */

export interface OcorrenciaSobra {
  data: string;
  /** Pax equivalente realizado (não o previsto). */
  paxReal: number;
  /** Quantidade produzida no dia, em gramas (snapshot do quantitativo). */
  produzidoG: number;
  /** Sobra pesada no fechamento, em quilos. */
  sobraKg: number;
}

export type ConfiancaSugestao = "alta" | "media" | "baixa";

export type StatusSugestao =
  | "sugestao"
  | "estavel"
  | "dados_insuficientes"
  | "sem_percentual"
  | "sem_gramatura";

export interface SugestaoPercentual {
  status: StatusSugestao;
  porcentagemAtual: number | null;
  porcentagemSugerida: number | null;
  variacaoPct: number | null;
  ocorrencias: number;
  paxMedio: number | null;
  consumoPorPaxG: number | null;
  percentualObservado: number | null;
  confianca: ConfiancaSugestao;
  evidencias: string[];
  descartadas: string[];
}

function arredondar(valor: number, casas = 2): number {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
}

function clamp(valor: number, minimo: number, maximo: number): number {
  return Math.min(Math.max(valor, minimo), maximo);
}

export function sugerirPercentual(entrada: {
  ocorrencias: OcorrenciaSobra[];
  porcentagemAtual: number | null;
  /** Gramatura do grupo em gramas por adulto equivalente. */
  gramaturaG: number | null;
  minimoOcorrencias?: number;
  /** 0,5 = anda metade do caminho até o observado. */
  fatorSuavizacao?: number;
  /** Teto de variação sobre o percentual atual (%). */
  variacaoMaximaPct?: number;
}): SugestaoPercentual {
  const minimo = entrada.minimoOcorrencias ?? 3;
  const fator = entrada.fatorSuavizacao ?? 0.5;
  const variacaoMaxima = entrada.variacaoMaximaPct ?? 30;

  const base: SugestaoPercentual = {
    status: "dados_insuficientes",
    porcentagemAtual: entrada.porcentagemAtual,
    porcentagemSugerida: null,
    variacaoPct: null,
    ocorrencias: 0,
    paxMedio: null,
    consumoPorPaxG: null,
    percentualObservado: null,
    confianca: "baixa",
    evidencias: [],
    descartadas: [],
  };

  if (entrada.gramaturaG === null || entrada.gramaturaG <= 0) {
    return { ...base, status: "sem_gramatura", evidencias: ["Grupo sem gramatura configurada — não há base de comparação."] };
  }
  if (entrada.porcentagemAtual === null) {
    return { ...base, status: "sem_percentual", evidencias: ["Item sem percentual definido no modelo."] };
  }

  const descartadas: string[] = [];
  const validas: Array<{ data: string; pax: number; produzidoG: number; consumidoG: number }> = [];

  for (const ocorrencia of entrada.ocorrencias) {
    if (!Number.isFinite(ocorrencia.paxReal) || ocorrencia.paxReal <= 0) {
      descartadas.push(`${ocorrencia.data}: sem pax realizado.`);
      continue;
    }
    if (!Number.isFinite(ocorrencia.produzidoG) || ocorrencia.produzidoG <= 0) {
      descartadas.push(`${ocorrencia.data}: sem quantidade produzida registrada.`);
      continue;
    }
    if (!Number.isFinite(ocorrencia.sobraKg) || ocorrencia.sobraKg < 0) {
      descartadas.push(`${ocorrencia.data}: sobra inválida.`);
      continue;
    }
    const sobraG = ocorrencia.sobraKg * 1000;
    // 5% de folga cobre pesagem de cuba/prato com resíduo aderido.
    if (sobraG > ocorrencia.produzidoG * 1.05) {
      descartadas.push(`${ocorrencia.data}: sobra (${ocorrencia.sobraKg} kg) maior que o produzido — pesagem descartada.`);
      continue;
    }
    validas.push({
      data: ocorrencia.data,
      pax: ocorrencia.paxReal,
      produzidoG: ocorrencia.produzidoG,
      consumidoG: Math.max(ocorrencia.produzidoG - sobraG, 0),
    });
  }

  if (validas.length < minimo) {
    return {
      ...base,
      ocorrencias: validas.length,
      descartadas,
      evidencias: [
        `Pesagens válidas: ${validas.length} de ${entrada.ocorrencias.length} (mínimo ${minimo} para sugerir).`,
      ],
    };
  }

  const paxTotal = validas.reduce((soma, item) => soma + item.pax, 0);
  const consumidoTotal = validas.reduce((soma, item) => soma + item.consumidoG, 0);
  const paxMedio = arredondar(paxTotal / validas.length, 2);
  const consumoPorPaxG = arredondar(consumidoTotal / paxTotal, 3);
  const percentualObservado = arredondar((consumoPorPaxG / entrada.gramaturaG) * 100, 2);

  const delta = percentualObservado - entrada.porcentagemAtual;
  const confianca: ConfiancaSugestao = validas.length >= 6 ? "alta" : validas.length >= 4 ? "media" : "baixa";

  // Abaixo de 1 ponto percentual o desvio é ruído de pesagem/buffet.
  if (Math.abs(delta) < 1) {
    return {
      ...base,
      status: "estavel",
      ocorrencias: validas.length,
      paxMedio,
      consumoPorPaxG,
      percentualObservado,
      confianca,
      descartadas,
      evidencias: [
        `Consumo observado ${consumoPorPaxG} g/pessoa ≈ ${percentualObservado}% — dentro da faixa do percentual atual (${entrada.porcentagemAtual}%).`,
        `Amostra: ${validas.length} dia(s), pax médio ${paxMedio}.`,
      ],
    };
  }

  const bruto = entrada.porcentagemAtual + fator * delta;
  const pisoVariacao = entrada.porcentagemAtual * (1 - variacaoMaxima / 100);
  const tetoVariacao = entrada.porcentagemAtual * (1 + variacaoMaxima / 100);
  const sugerida = arredondar(clamp(clamp(bruto, pisoVariacao, tetoVariacao), 0.01, 100), 2);

  const limitada = bruto !== clamp(bruto, pisoVariacao, tetoVariacao);
  const evidencias = [
    `Consumo observado ${consumoPorPaxG} g/pessoa sobre gramatura de ${entrada.gramaturaG} g = ${percentualObservado}%.`,
    `Percentual atual ${entrada.porcentagemAtual}% → sugerido ${sugerida}% (${delta > 0 ? "+" : ""}${arredondar(delta, 2)} p.p. no observado).`,
    `Amostra: ${validas.length} dia(s), pax médio ${paxMedio}.`,
  ];
  if (limitada) {
    evidencias.push(`Variação limitada a ±${variacaoMaxima}% do percentual atual para não virar mudança estrutural.`);
  }

  return {
    status: "sugestao",
    porcentagemAtual: entrada.porcentagemAtual,
    porcentagemSugerida: sugerida,
    variacaoPct: arredondar(((sugerida - entrada.porcentagemAtual) / entrada.porcentagemAtual) * 100, 2),
    ocorrencias: validas.length,
    paxMedio,
    consumoPorPaxG,
    percentualObservado,
    confianca,
    evidencias,
    descartadas,
  };
}
