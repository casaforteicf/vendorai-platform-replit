/**
 * Importação de receita por PDF — leitura e interpretação.
 *
 * A IA (gateway existente, feature `document_extraction`) LÊ o PDF e devolve
 * uma estrutura. O código abaixo é determinístico: normaliza unidades, calcula
 * quantidade por porção, aponta o que faltou e nunca completa campo ausente
 * com valor inventado. A gravação só acontece depois da revisão humana.
 *
 * Regras deliberadas:
 *  - `kg` → `g` e `l` → `ml`; medida caseira (colher, xícara, pitada) vira
 *    pendência de padronização, não conversão chutada;
 *  - quantidade da ficha é POR PORÇÃO (o schema é `quantidade_por_porcao`);
 *    a quantidade original fica registrada na observação do insumo;
 *  - rendimento ausente bloqueia a gravação (não dá para ratear sem rendimento);
 *  - nenhuma ficha nasce `validada`: quem valida é o responsável técnico.
 */
import { z } from "zod/v4";
import { callOpenAIFileExtraction } from "../ai-gateway.js";

export const UNIDADES_BASE = ["g", "ml", "un"] as const;
export type UnidadeBase = (typeof UNIDADES_BASE)[number];

export const ingredientSchema = z.object({
  nome: z.string().trim().min(1).max(200),
  quantidade: z.number().finite().nonnegative().nullable().optional(),
  unidade: z.string().trim().max(40).nullable().optional(),
  pesoBrutoG: z.number().finite().nonnegative().nullable().optional(),
  pesoLiquidoG: z.number().finite().nonnegative().nullable().optional(),
  fatorCorrecao: z.number().finite().positive().nullable().optional(),
  observacao: z.string().trim().max(500).nullable().optional(),
});

export const etapaSchema = z.object({
  ordem: z.number().int().min(1).max(200).optional(),
  descricao: z.string().trim().min(1).max(4000),
  tempoMin: z.number().finite().nonnegative().nullable().optional(),
});

export const equipamentoSchema = z.object({
  nome: z.string().trim().min(1).max(200),
  programa: z.string().trim().max(200).nullable().optional(),
  temperaturaC: z.number().finite().nullable().optional(),
  tempoMin: z.number().finite().nonnegative().nullable().optional(),
  observacao: z.string().trim().max(500).nullable().optional(),
});

export const receitaExtraidaSchema = z.object({
  codigo: z.string().trim().max(20).nullable().optional(),
  nome: z.string().trim().min(1).max(120),
  categoria: z.string().trim().max(80).nullable().optional(),
  descricao: z.string().trim().max(2000).nullable().optional(),
  rendimentoPorcoes: z.number().finite().positive().nullable().optional(),
  pesoFinalG: z.number().finite().positive().nullable().optional(),
  pesoPorcaoG: z.number().finite().positive().nullable().optional(),
  ingredientes: z.array(ingredientSchema).max(200).default([]),
  etapas: z.array(etapaSchema).max(200).default([]),
  equipamentos: z.array(equipamentoSchema).max(50).default([]),
  alergenicos: z.array(z.string().trim().max(120)).max(50).default([]),
  restricoes: z.array(z.string().trim().max(200)).max(50).default([]),
  conservacao: z.string().trim().max(1000).nullable().optional(),
  validade: z.string().trim().max(200).nullable().optional(),
  observacoes: z.string().trim().max(4000).nullable().optional(),
  confianca: z.number().min(0).max(1).nullable().optional(),
  pendencias: z.array(z.string().trim().max(500)).max(100).default([]),
});

export type ReceitaExtraida = z.infer<typeof receitaExtraidaSchema>;

export type InsumoNormalizado = {
  nome: string;
  unidadeBase: UnidadeBase;
  quantidadePorPorcao: number | null;
  quantidadeOriginal: number | null;
  unidadeOriginal: string | null;
  fatorCorrecao: number;
  observacao: string | null;
};

export type ReceitaNormalizada = Omit<ReceitaExtraida, "ingredientes"> & {
  ingredientes: InsumoNormalizado[];
  modoPreparo: string;
};

export type ResultadoInterpretacao = {
  receita: ReceitaNormalizada;
  pendencias: string[];
  avisos: string[];
  meta: { tokensSaida: number; confianca: number | null };
};

const MEDIDAS_CASEIRAS = /^(colher|x[ií]cara|copo|pitada|punhado|dente|folha|ramo|caixa|pacote|lata|garrafa|unidade|fatia|rodela)/i;
const A_GOSTO = /\b(a gosto|q\.?\s*b\.?|quanto baste|o quanto baste)\b/i;

function numero(valor: unknown): number | null {
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  if (typeof valor !== "string") return null;
  const bruto = valor.trim();
  if (!bruto) return null;
  const normalizado = bruto.includes(",") ? bruto.replace(/\./g, "").replace(",", ".") : bruto;
  const achado = normalizado.match(/-?\d+(?:\.\d+)?/);
  if (!achado) return null;
  const n = Number(achado[0]);
  return Number.isFinite(n) ? n : null;
}

function texto(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const limpo = valor.replace(/\s+/g, " ").trim();
  return limpo || null;
}

/** Converte a unidade para a base do sistema, sem inventar fator caseiro. */
export function normalizarUnidade(
  quantidade: number | null,
  unidade: string | null,
): { quantidade: number | null; unidade: UnidadeBase; pendencia: string | null } {
  const u = (unidade ?? "").trim().toLowerCase();
  if (!u) return { quantidade, unidade: "un", pendencia: "unidade ausente" };
  if (["g", "grama", "gramas", "gr"].includes(u)) return { quantidade, unidade: "g", pendencia: null };
  if (["kg", "quilo", "quilos", "quilograma", "quilogramas"].includes(u)) {
    return { quantidade: quantidade === null ? null : quantidade * 1000, unidade: "g", pendencia: null };
  }
  if (["ml", "mililitro", "mililitros"].includes(u)) return { quantidade, unidade: "ml", pendencia: null };
  if (["l", "litro", "litros"].includes(u)) {
    return { quantidade: quantidade === null ? null : quantidade * 1000, unidade: "ml", pendencia: null };
  }
  if (["un", "und", "unidade", "unidades", "pç", "pc", "peça", "peças"].includes(u)) {
    return { quantidade, unidade: "un", pendencia: null };
  }
  if (MEDIDAS_CASEIRAS.test(u)) {
    return { quantidade: null, unidade: "un", pendencia: `medida caseira "${unidade}" precisa de padronização` };
  }
  return { quantidade: null, unidade: "un", pendencia: `unidade "${unidade}" não reconhecida` };
}

/** Modo de preparo preservando a ordem e os tempos informados. */
export function montarModoPreparo(etapas: Array<{ descricao: string; tempoMin?: number | null }>): string {
  return etapas
    .map((etapa, indice) => {
      const tempo = etapa.tempoMin ? ` (${etapa.tempoMin} min)` : "";
      return `${indice + 1}. ${etapa.descricao.trim()}${tempo}`;
    })
    .join("\n");
}

function arredondar(valor: number, casas = 4): number {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
}

/**
 * Normaliza a extração bruta da IA. Puro: não chama IA nem banco — é o que os
 * testes cobrem e o que garante que a prévia e a gravação usem a mesma regra.
 */
export function normalizarExtracao(
  bruta: unknown,
  opcoes: { rendimentoInformado?: number | null } = {},
): { receita: ReceitaNormalizada; pendencias: string[]; avisos: string[] } {
  const parsed = receitaExtraidaSchema.safeParse(bruta);
  if (!parsed.success) {
    throw new Error("A leitura do PDF não devolveu uma receita válida.");
  }
  const dados = parsed.data;
  const pendencias = new Set<string>(dados.pendencias.map((p) => p.trim()).filter(Boolean));
  const avisos: string[] = [];

  const rendimento = opcoes.rendimentoInformado ?? dados.rendimentoPorcoes ?? null;
  if (!rendimento || rendimento <= 0) {
    pendencias.add("Rendimento em porções não informado no documento — obrigatório para calcular a ficha.");
  }

  const ingredientes: InsumoNormalizado[] = [];
  for (const item of dados.ingredientes) {
    const nome = item.nome.trim();
    const quantidade = item.quantidade ?? null;
    const unidade = texto(item.unidade);
    const conversao = normalizarUnidade(quantidade, unidade);
    if (conversao.pendencia) pendencias.add(`${nome}: ${conversao.pendencia}`);
    if (quantidade === null) pendencias.add(`${nome}: quantidade não informada.`);
    if (A_GOSTO.test(`${nome} ${item.observacao ?? ""}`)) {
      pendencias.add(`${nome}: informado "a gosto" — padronizar quantidade.`);
    }

    const fator = item.fatorCorrecao && item.fatorCorrecao > 0 ? item.fatorCorrecao : 1;
    const porPorcao = conversao.quantidade !== null && rendimento && rendimento > 0
      ? arredondar(conversao.quantidade / rendimento)
      : null;

    const detalhes: string[] = [];
    if (quantidade !== null && unidade) detalhes.push(`Documento: ${quantidade} ${unidade} para ${rendimento ?? "?"} porção(ões)`);
    if (item.pesoBrutoG) detalhes.push(`PB ${item.pesoBrutoG} g`);
    if (item.pesoLiquidoG) detalhes.push(`PL ${item.pesoLiquidoG} g`);
    if (item.observacao) detalhes.push(item.observacao);

    ingredientes.push({
      nome,
      unidadeBase: conversao.unidade,
      quantidadePorPorcao: porPorcao,
      quantidadeOriginal: quantidade,
      unidadeOriginal: unidade,
      fatorCorrecao: fator,
      observacao: detalhes.join(" · ") || null,
    });
  }

  if (ingredientes.length === 0) pendencias.add("Nenhum ingrediente identificado no PDF.");
  for (const item of ingredientes) {
    if (item.quantidadePorPorcao === null) pendencias.add(`${item.nome}: sem quantidade por porção — ficha não pode gerar compra.`);
  }

  const etapas = [...dados.etapas]
    .sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
    .map((etapa, indice) => ({ ...etapa, ordem: etapa.ordem ?? indice + 1 }));
  if (etapas.length === 0) pendencias.add("Modo de preparo não identificado no PDF.");

  const modoPreparo = montarModoPreparo(etapas);
  if (dados.equipamentos.length === 0) {
    avisos.push("Nenhum equipamento citado no documento; o vínculo pode ser feito na ficha.");
  }

  if (dados.rendimentoPorcoes && dados.pesoPorcaoG) {
    const calculado = arredondar(dados.pesoPorcaoG, 3);
    if (dados.pesoFinalG && Math.abs(dados.pesoFinalG / dados.rendimentoPorcoes - calculado) > Math.max(1, calculado * 0.05)) {
      avisos.push("Peso final ÷ rendimento diverge do peso por porção informado; confira antes de salvar.");
    }
  }

  return {
    receita: {
      ...dados,
      ingredientes,
      etapas,
      modoPreparo,
      rendimentoPorcoes: rendimento,
    },
    pendencias: [...pendencias],
    avisos,
  };
}

const PROMPT = `Você lê uma ficha técnica de receita de cozinha (PDF) e devolve SOMENTE JSON válido, em português.

Regras obrigatórias:
1. Extraia apenas o que está escrito no documento. NUNCA invente ingrediente, quantidade, rendimento, tempo ou temperatura.
2. Campo ausente = null. Ingrediente "a gosto" = quantidade null e registre em observacao.
3. Preserve o texto das etapas e a ordem original. Some tempos apenas quando o documento informar.
4. Unidades: mantenha a unidade original em "unidade" (kg, g, ml, l, un, colher...). NÃO converta.
5. Rendimento: use o número de porções declarado. Se o documento trouxer apenas peso total, deixe rendimentoPorcoes null e explique em pendencias.
6. Equipamentos: só os citados (forno, combinado, fritadeira...), com programa/temperatura/tempo quando houver.
7. Alergênicos/restrições: só se o documento declarar.
8. Liste em "pendencias" tudo que impede uma ficha completa (quantidade ausente, rendimento ausente, medida caseira, peça sem peso, etapa incompleta).
9. "confianca": 0 a 1, sua confiança na leitura.

Formato exato:
{
 "codigo": string|null,
 "nome": string,
 "categoria": string|null,
 "descricao": string|null,
 "rendimentoPorcoes": number|null,
 "pesoFinalG": number|null,
 "pesoPorcaoG": number|null,
 "ingredientes": [{"nome": string, "quantidade": number|null, "unidade": string|null, "pesoBrutoG": number|null, "pesoLiquidoG": number|null, "fatorCorrecao": number|null, "observacao": string|null}],
 "etapas": [{"ordem": number, "descricao": string, "tempoMin": number|null}],
 "equipamentos": [{"nome": string, "programa": string|null, "temperaturaC": number|null, "tempoMin": number|null, "observacao": string|null}],
 "alergenicos": [string],
 "restricoes": [string],
 "conservacao": string|null,
 "validade": string|null,
 "observacoes": string|null,
 "confianca": number,
 "pendencias": [string]
}`;

function extrairJson(texto: string): unknown {
  const semCerca = texto.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const inicio = semCerca.indexOf("{");
  const fim = semCerca.lastIndexOf("}");
  if (inicio < 0 || fim <= inicio) throw new Error("A IA não devolveu JSON.");
  return JSON.parse(semCerca.slice(inicio, fim + 1));
}

/** Lê o PDF com a IA existente e devolve a receita normalizada + pendências. */
export async function interpretarReceitaPdf(
  tenantId: string,
  arquivo: { buffer: Buffer; nomeArquivo: string },
): Promise<ResultadoInterpretacao> {
  const inicio = arquivo.buffer.subarray(0, 5).toString("latin1");
  if (inicio !== "%PDF-") throw new Error("O arquivo enviado não é um PDF válido.");
  if (arquivo.buffer.length > 12 * 1024 * 1024) throw new Error("PDF acima de 12 MB.");

  const resposta = await callOpenAIFileExtraction(
    tenantId,
    "document_extraction",
    { buffer: arquivo.buffer, mimeType: "application/pdf", filename: arquivo.nomeArquivo },
    PROMPT,
    { maxTokens: 4000, model: "gpt-4.1-mini" },
  );
  const bruto = extrairJson(resposta.content || "");
  const normalizado = normalizarExtracao(bruto);

  return {
    ...normalizado,
    meta: {
      tokensSaida: resposta.outputTokens,
      confianca: normalizado.receita.confianca ?? null,
    },
  };
}
