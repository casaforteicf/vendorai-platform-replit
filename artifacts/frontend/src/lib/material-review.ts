/**
 * Avaliação de material de marketing com vocabulário por segmento.
 *
 * Motivo (03/12/2026): a revisão usava uma lista fixa de "prova" e "oferta"
 * pensada para construção civil. Num tenant de hotelaria a sugestão aparecia
 * como "Sem prova: cite obra entregue…", que não faz sentido para o negócio.
 *
 * A avaliação continua heurística e determinística (sem IA, sem custo), mas o
 * vocabulário agora vem do contexto do negócio — inferido do tenant/campanha,
 * caindo para "geral" quando não há sinal suficiente. A tela nunca afirma que
 * a peça TEM prova social: ela só diz o que está faltando.
 */

export type ContextoNegocio =
  | "hotelaria"
  | "construcao"
  | "varejo"
  | "servicos"
  | "saude"
  | "educacao"
  | "veiculos"
  | "geral";

type Vocabulario = {
  /** Padrões que contam como prova concreta (avaliação, número, garantia…). */
  prova: RegExp;
  /** Padrões que contam como oferta concreta (preço, prazo, condição…). */
  oferta: RegExp;
  /** Sugestão quando falta prova social/resultado. */
  semProva: string;
  /** Sugestão quando falta oferta concreta. */
  semOferta: string;
  /** Ponto forte quando a prova é encontrada. */
  provaOk: string;
};

const GERAL: Vocabulario = {
  prova: /(cliente|clientes|avalia|depoimento|resultado|garantia|\d+\s*(anos|clientes|projetos|atendimentos))/i,
  oferta: /(\d+\s*%|r\$\s*\d|a partir de|em até|em ate|grátis|gratis|sem juros|frete|24h|\d+x|desconto|condição|condicao)/i,
  semProva: "Sem prova: cite um resultado concreto, avaliação de cliente, depoimento ou garantia",
  semOferta: "Nenhuma oferta concreta: inclua preço, prazo, condição ou benefício claro",
  provaOk: "Prova concreta (cliente, resultado, garantia)",
};

const VOCABULARIO: Record<ContextoNegocio, Vocabulario> = {
  hotelaria: {
    prova: /(avalia|avaliaç|nota\s*\d|hóspede|hospede|hóspedes|tripadvisor|booking|google|depoimento|desde\s*\d{4}|\d+\s*(anos|hóspedes|suítes|suite|quartos))/i,
    oferta: /(diária|diaria|diárias|pacote|temporada|café da manhã|cafe da manha|all inclusive|pensão|pensao|meia pensão|r\$\s*\d|\d+\s*%|\d+\s*(noites|dias)|a partir de|incluso|grátis|gratis)/i,
    semProva: "Sem prova: cite avaliação de hóspedes, nota, tempo de operação ou depoimento real",
    semOferta: "Nenhuma oferta concreta: inclua diária, pacote, período, o que está incluso ou condição de reserva",
    provaOk: "Prova concreta (avaliação, hóspedes, tempo de operação)",
  },
  construcao: {
    prova: /(obra|obras|projeto|projetos|entrega|entregamos|cliente|clientes|engenharia|engenheiro|m²|\d+\s*(anos|obras|clientes|projetos)|garantia)/i,
    oferta: /(\d+\s*%|r\$\s*\d|a partir de|prazo|parcelas|entrada|financiamento|m²|metragem)/i,
    semProva: "Sem prova: cite obra entregue, número de clientes, avaliação ou garantia",
    semOferta: "Nenhuma oferta concreta: inclua preço, prazo, metragem ou condição",
    provaOk: "Prova concreta (obra, cliente, garantia)",
  },
  varejo: {
    prova: /(cliente|clientes|avalia|nota|vendas|desde\s*\d{4}|\d+\s*anos|troca|garantia)/i,
    oferta: /(\d+\s*%|r\$\s*\d|frete|parcelas|desconto|leve\s*\d|compre\s*\d|a partir de)/i,
    semProva: "Sem prova: cite avaliação de clientes, número de vendas, tempo de loja ou política de troca",
    semOferta: "Nenhuma oferta concreta: inclua preço, desconto, frete ou parcelamento",
    provaOk: "Prova concreta (avaliação, vendas, garantia)",
  },
  servicos: {
    prova: /(cliente|clientes|case|resultado|depoimento|desde\s*\d{4}|\d+\s*anos|garantia)/i,
    oferta: /(\d+\s*%|r\$\s*\d|a partir de|diagnóstico|diagnostico|primeira|consulta|prazo|sem custo)/i,
    semProva: "Sem prova: cite um case, resultado de cliente, depoimento ou tempo de atuação",
    semOferta: "Nenhuma oferta concreta: inclua escopo, investimento, prazo ou condição inicial",
    provaOk: "Prova concreta (case, resultado, tempo de atuação)",
  },
  saude: {
    prova: /(paciente|pacientes|avalia|nota|desde\s*\d{4}|\d+\s*anos|especialista|formação|formacao|crm|cro|credenciado)/i,
    oferta: /(consulta|avaliação|avaliacao|check-?up|convênio|convenio|pacote|r\$\s*\d|\d+\s*%|a partir de)/i,
    semProva: "Sem prova: cite avaliação de pacientes, credencial profissional ou tempo de atuação",
    semOferta: "Nenhuma oferta concreta: inclua tipo de atendimento, condição, convênio ou investimento",
    provaOk: "Prova concreta (avaliação, credencial, tempo de atuação)",
  },
  educacao: {
    prova: /(aluno|alunos|aprova|avalia|nota|mec|desde\s*\d{4}|\d+\s*anos|formado|egresso)/i,
    oferta: /(mensalidade|bolsa|\d+\s*%|matrícula|matricula|aula|turma|desconto|r\$\s*\d|a partir de)/i,
    semProva: "Sem prova: cite aprovação de alunos, avaliação, nota institucional ou tempo de escola",
    semOferta: "Nenhuma oferta concreta: inclua mensalidade, bolsa, desconto, turma ou condição de matrícula",
    provaOk: "Prova concreta (aprovação, avaliação, tempo de escola)",
  },
  veiculos: {
    prova: /(cliente|clientes|avalia|desde\s*\d{4}|\d+\s*anos|revisão|revisao|garantia|\d+\s*km|laudo)/i,
    oferta: /(r\$\s*\d|\d+\s*%|entrada|parcelas|troca|financiamento|km|a partir de|ipva|documento)/i,
    semProva: "Sem prova: cite avaliação de clientes, laudo, revisão, garantia ou tempo de loja",
    semOferta: "Nenhuma oferta concreta: inclua preço, entrada, parcelas, troca ou financiamento",
    provaOk: "Prova concreta (avaliação, laudo, garantia)",
  },
  geral: GERAL,
};

/** Palavras que identificam o segmento a partir de textos do tenant/campanha. */
const PISTAS: Array<[ContextoNegocio, RegExp]> = [
  ["hotelaria", /\b(hotel|pousada|resort|termas|hospedagem|hóspede|hospede|di[aá]ria|turismo|viagem|chalé|chale)\b/i],
  ["construcao", /\b(obra|constru|engenharia|reforma|arquitet|construtora|cimento|alvenaria|m[²2])\b/i],
  ["varejo", /\b(loja|varejo|moda|cole[cç][aã]o|boutique|supermercado|mercearia)\b/i],
  ["saude", /\b(cl[ií]nica|sa[uú]de|m[eé]dic|dentist|odonto|est[eé]tica|fisioterap|psicolog)\b/i],
  ["educacao", /\b(escola|curso|faculdade|educa[cç][aã]o|col[eé]gio|colegio|treinamento)\b/i],
  ["veiculos", /\b(ve[ií]culo|carro|concession[aá]ria|moto|caminh[aã]o|automotiv)\b/i],
  ["servicos", /\b(consultoria|servi[cç]o|ag[eê]ncia|escrit[oó]rio|assessoria|contabil)\b/i],
];

/**
 * Infere o segmento a partir de textos livres (nome do tenant, campanha,
 * produto, tema da peça). Sem sinal suficiente, devolve "geral" — nunca chuta
 * um segmento específico.
 */
export function inferirContexto(...textos: Array<string | null | undefined>): ContextoNegocio {
  const base = textos.filter(Boolean).join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (!base.trim()) return "geral";

  let melhorContexto: ContextoNegocio = "geral";
  let melhorContagem = 0;
  for (const [contexto, regex] of PISTAS) {
    const ocorrencias = (base.match(regex) ?? []).length;
    if (ocorrencias > melhorContagem) {
      melhorContagem = ocorrencias;
      melhorContexto = contexto;
    }
  }
  return melhorContexto;
}

const ABERTURA_GENERICA = /^(descubra|conheca|saiba|confira|venha|aproveite|conheça|entenda|veja)\b/i;
const CTA_VERBO = /^(reserve|solicite|peca|peça|fale|garanta|baixe|agende|compre|chame|clique|whatsapp|ligue|assine|teste)\b/i;

export type AvaliacaoMaterial = {
  score: number;
  fortes: string[];
  sugestoes: string[];
  contexto: ContextoNegocio;
};

export function avaliarMaterial(
  input: { headline: string; support: string; cta: string; hasMedia: boolean },
  contexto: ContextoNegocio = "geral",
): AvaliacaoMaterial {
  const headline = input.headline.trim();
  const support = input.support.trim();
  const cta = input.cta.trim();
  const vocabulario = VOCABULARIO[contexto] ?? GERAL;
  const fortes: string[] = [];
  const sugestoes: string[] = [];
  let score = 40;

  if (headline.length >= 18 && headline.length <= 70) { score += 14; fortes.push("Headline curta e legível"); }
  else if (headline.length > 70) { score += 6; sugestoes.push("Encurtar a headline: acima de 70 caracteres some no feed"); }
  else { sugestoes.push("Headline curta demais: falta o benefício principal"); }

  if (ABERTURA_GENERICA.test(headline)) {
    score -= 10;
    sugestoes.push("Headline abre com termo genérico (\"Descubra\", \"Conheça\"…): troque por um benefício concreto");
  }

  if (vocabulario.oferta.test(`${headline} ${support}`)) { score += 10; fortes.push("Oferta com número (preço, prazo ou condição)"); }
  else sugestoes.push(vocabulario.semOferta);

  if (vocabulario.prova.test(`${headline} ${support}`)) { score += 8; fortes.push(vocabulario.provaOk); }
  else sugestoes.push(vocabulario.semProva);

  if (CTA_VERBO.test(cta) && cta.split(/\s+/).length <= 4) { score += 10; fortes.push("CTA curto com verbo de ação"); }
  else if (cta.length >= 4) { score += 4; sugestoes.push("CTA sem verbo de ação direto (Reserve, Solicite, Fale, Garanta…)"); }
  else sugestoes.push("CTA ausente ou vazio");

  if (support.length >= 25 && support.length <= 140) score += 6;
  else if (support.length > 140) sugestoes.push("Texto de apoio longo: acima de 140 caracteres o leitor não termina");

  if (input.hasMedia) { score += 10; fortes.push("Mídia principal publicada"); }
  else sugestoes.push("Sem mídia principal: gere a imagem/vídeo antes de aprovar");

  if (headline && support && headline.toLowerCase() === support.toLowerCase()) {
    score -= 8;
    sugestoes.push("Headline e texto de apoio são iguais: use o apoio para provar, não para repetir");
  }

  return {
    score: Math.max(20, Math.min(100, score)),
    fortes,
    sugestoes,
    contexto,
  };
}
