/**
 * Portão de qualidade da copy de marketing.
 *
 * Motivo (03/12/2026): a revisão de material no tenant de hotelaria entregava
 * "Entenda as opções disponíveis e o que faz a diferença na sua escolha" — uma
 * frase que não diz nada, ocupa espaço nobre do criativo e não vende. O prompt
 * já proibia "saiba mais"/"conheça", mas o modelo escapava com sinônimos vazios
 * e nada validava a saída.
 *
 * Aqui a saída passa por uma verificação determinística (sem custo):
 *  - BLOQUEANTES: frase vazia/genérica, headline repetindo o tema, CTA sem verbo;
 *    com bloqueante, a geração pede uma segunda tentativa com instrução corretiva.
 *  - AVISOS: ausência de qualquer elemento concreto (número, lugar, amenidade,
 *    produto). Não bloqueia para não travar produção, mas fica registrado.
 */

export type CopyPeca = {
  headline: string;
  supportingText: string;
  cta: string;
};

export type CopyQuality = {
  ok: boolean;
  bloqueantes: string[];
  avisos: string[];
};

/** Frases que não informam nada — custam espaço e não vendem. */
const FRASES_VAZIAS = [
  /entenda\s+(as|os|o)\s+opç/i,
  /o que faz a diferença/i,
  /saiba\s+mais/i,
  /tire\s+(suas\s+)?d[úu]vidas/i,
  /descubra\s+(tudo|o\s+que|como)/i,
  /conhe[çc]a\s+(o|a|os|as|tudo|nosso|nossa)/i,
  /venha\s+conhecer/i,
  /n[ãa]o\s+perca/i,
  /imperd[íi]vel/i,
  /a\s+melhor\s+op[çc][ãa]o/i,
  /qualidade\s+e\s+confian[çc]a/i,
  /realize\s+seu\s+sonho/i,
];

/** Verbos aceitos no CTA (ação explícita). */
const CTA_VERBO = /^(reserve|reservar|solicite|solicitar|peça|peca|fale|garanta|garantir|baixe|baixar|agende|agendar|compre|comprar|chame|clique|whatsapp|ligue|assine|teste|conheça|conheca|aproveite|aproveitar|confira)\b/i;

/** Elementos que dão concretude: número, moeda, tempo, lugar, amenidade, produto. */
const CONCRETO = /(\d|r\$|%|\b(di[áa]ria|pacote|temporada|caf[ée]|caf[ée]\s+da\s+manh[ãa]|all\s*inclusive|open\s*bar|quarto|su[íi]te|piscina|spa|recrea[çc][ãa]o|obra|m²|projeto|entrega|garantia|avalia[çc][ãa]o|nota|h[óo]spede|cliente|ano|anos|dias|noites|km|bairro|condom[íi]nio|cidade)\b)/i;

function frasesVaziasEm(texto: string): string[] {
  return FRASES_VAZIAS.filter((regex) => regex.test(texto)).map((regex) => regex.source);
}

/**
 * Avalia a copy. `tema` é opcional: quando informado, penaliza headline que só
 * repete o enunciado do briefing.
 */
export function avaliarCopy(peca: CopyPeca, tema?: string): CopyQuality {
  const headline = peca.headline.trim();
  const support = peca.supportingText.trim();
  const cta = peca.cta.trim();
  const bloqueantes: string[] = [];
  const avisos: string[] = [];

  // Headline
  if (headline.length < 18) bloqueantes.push("headline curta demais (menos de 18 caracteres)");
  if (headline.length > 70) bloqueantes.push("headline acima de 70 caracteres");
  const vaziasHeadline = frasesVaziasEm(headline);
  if (vaziasHeadline.length > 0) bloqueantes.push("headline com frase vazia");
  if (tema) {
    const normalizar = (texto: string) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const temaNorm = normalizar(tema);
    const headlineNorm = normalizar(headline);
    if (temaNorm && (headlineNorm === temaNorm || headlineNorm.startsWith(temaNorm.slice(0, Math.min(24, temaNorm.length))))) {
      bloqueantes.push("headline repete o tema do briefing");
    }
  }

  // Texto de apoio
  if (support.length < 25) bloqueantes.push("texto de apoio curto demais (menos de 25 caracteres)");
  if (support.length > 140) avisos.push("texto de apoio acima de 140 caracteres");
  const vaziasSupport = frasesVaziasEm(support);
  if (vaziasSupport.length > 0) bloqueantes.push("texto de apoio com frase vazia");

  // CTA
  if (!cta) bloqueantes.push("CTA ausente");
  else if (!CTA_VERBO.test(cta)) bloqueantes.push("CTA sem verbo de ação");
  if (cta && cta.split(/\s+/).length > 6) avisos.push("CTA com mais de 6 palavras");

  // Concretude: pelo menos um elemento real na peça inteira.
  if (!CONCRETO.test(`${headline} ${support}`)) {
    avisos.push("nenhum elemento concreto (número, lugar, amenidade, produto) na peça");
  }

  return { ok: bloqueantes.length === 0, bloqueantes, avisos };
}

/** Instrução corretiva para a segunda tentativa, derivada dos bloqueantes. */
export function instrucaoCorretiva(quality: CopyQuality): string {
  return [
    "A tentativa anterior foi rejeitada pelo controle de qualidade.",
    `Problemas: ${quality.bloqueantes.join("; ")}.`,
    "Reescreva sem frases genéricas: cada frase precisa citar um fato concreto do material fornecido",
    "(amenidade, produto, período, lugar ou número). Se o dado não estiver no material, escreva sobre o benefício",
    "de forma específica, sem inventar preço ou promessa.",
  ].join(" ");
}
