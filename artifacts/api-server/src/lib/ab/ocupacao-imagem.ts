/**
 * Ocupação por imagem — leitura e normalização.
 *
 * A IA extrai a tabela da foto/print; este módulo é determinístico:
 *  - data só vira ISO com ano explícito (sem inventar ano);
 *  - zero é zero; célula ausente é null (não vira 0);
 *  - inteiro negativo/ilegível vira null + pendência;
 *  - duplicidade de data e divergência PAX+CHD≠total são avisos, não correção
 *    silenciosa.
 */
import { z } from "zod/v4";
import { callOpenAIFileExtraction, callOpenAIImageExtraction } from "../ai-gateway.js";

export const linhaOcupacaoSchema = z.object({
  data: z.string().trim().max(40).nullable().optional(),
  adultos: z.number().finite().nullable().optional(),
  criancas: z.number().finite().nullable().optional(),
  uh: z.number().finite().nullable().optional(),
  chegadas: z.number().finite().nullable().optional(),
  saidas: z.number().finite().nullable().optional(),
  funcionarios: z.number().finite().nullable().optional(),
  refeicoesRefeitorio: z.number().finite().nullable().optional(),
  eventos: z.number().finite().nullable().optional(),
  visitantes: z.number().finite().nullable().optional(),
  dayUse: z.number().finite().nullable().optional(),
  passantes: z.number().finite().nullable().optional(),
  jantarExtra: z.number().finite().nullable().optional(),
  total: z.number().finite().nullable().optional(),
  observacao: z.string().trim().max(300).nullable().optional(),
});

export const extracaoOcupacaoSchema = z.object({
  linhas: z.array(linhaOcupacaoSchema).max(60),
  avisos: z.array(z.string().trim().max(300)).max(50).default([]),
  confianca: z.number().min(0).max(1).nullable().optional(),
});

export type LinhaOcupacaoExtraida = z.infer<typeof linhaOcupacaoSchema>;

export type LinhaOcupacaoNormalizada = {
  data: string;
  adultos: number | null;
  criancas: number | null;
  uh: number | null;
  chegadas: number | null;
  saidas: number | null;
  funcionarios: number | null;
  refeicoesRefeitorio: number | null;
  eventos: number | null;
  visitantes: number | null;
  dayUse: number | null;
  passantes: number | null;
  jantarExtra: number | null;
  total: number | null;
  observacao: string | null;
};

/** Converte DD/MM/AAAA, DD-MM-AAAA ou AAAA-MM-DD. Sem ano, devolve null. */
export function normalizarDataOcupacao(valor: unknown): string | null {
  const bruto = String(valor ?? "").trim();
  if (!bruto) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(bruto)) return bruto;
  const match = bruto.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
  if (!match) return null;
  const dia = Number(match[1]);
  const mes = Number(match[2]);
  if (dia < 1 || dia > 31 || mes < 1 || mes > 12) return null;
  return `${match[3]}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

function inteiro(valor: unknown): { valor: number | null; invalido: boolean } {
  if (valor === null || valor === undefined || valor === "") return { valor: null, invalido: false };
  const numero = typeof valor === "number" ? valor : Number(String(valor).replace(",", "."));
  if (!Number.isFinite(numero)) return { valor: null, invalido: true };
  const arredondado = Math.round(numero);
  if (arredondado < 0) return { valor: null, invalido: true };
  return { valor: arredondado, invalido: false };
}

export function normalizarLinhasOcupacao(bruta: unknown): {
  linhas: LinhaOcupacaoNormalizada[];
  avisos: string[];
  pendencias: string[];
  confianca: number | null;
} {
  const parsed = extracaoOcupacaoSchema.safeParse(bruta);
  if (!parsed.success) throw new Error("A leitura da imagem não devolveu uma tabela válida.");

  const avisos = new Set<string>(parsed.data.avisos.map((a) => a.trim()).filter(Boolean));
  const pendencias = new Set<string>();
  const linhas: LinhaOcupacaoNormalizada[] = [];
  const vistas = new Map<string, number>();

  for (const [indice, item] of parsed.data.linhas.entries()) {
    const data = normalizarDataOcupacao(item.data);
    if (!data) {
      pendencias.add(`Linha ${indice + 1}: data ausente ou sem ano explícito.`);
      continue;
    }
    if (vistas.has(data)) {
      avisos.add(`Data duplicada na imagem: ${data} (linhas ${vistas.get(data)} e ${indice + 1}).`);
      continue;
    }
    vistas.set(data, indice + 1);

    const campos = {
      adultos: inteiro(item.adultos),
      criancas: inteiro(item.criancas),
      uh: inteiro(item.uh),
      chegadas: inteiro(item.chegadas),
      saidas: inteiro(item.saidas),
      funcionarios: inteiro(item.funcionarios),
      refeicoesRefeitorio: inteiro(item.refeicoesRefeitorio),
      eventos: inteiro(item.eventos),
      visitantes: inteiro(item.visitantes),
      dayUse: inteiro(item.dayUse),
      passantes: inteiro(item.passantes),
      jantarExtra: inteiro(item.jantarExtra),
    };
    for (const [campo, resultado] of Object.entries(campos)) {
      if (resultado.invalido) pendencias.add(`${data}: ${campo} ilegível ou negativo — ficou nulo.`);
    }

    const total = inteiro(item.total);
    const soma = (campos.adultos.valor ?? 0) + (campos.criancas.valor ?? 0);
    if (total.valor !== null && (campos.adultos.valor !== null || campos.criancas.valor !== null) && soma !== total.valor) {
      avisos.add(`${data}: PAX+CHD (${soma}) difere do total informado (${total.valor}).`);
    }

    linhas.push({
      data,
      adultos: campos.adultos.valor,
      criancas: campos.criancas.valor,
      uh: campos.uh.valor,
      chegadas: campos.chegadas.valor,
      saidas: campos.saidas.valor,
      funcionarios: campos.funcionarios.valor,
      refeicoesRefeitorio: campos.refeicoesRefeitorio.valor,
      eventos: campos.eventos.valor,
      visitantes: campos.visitantes.valor,
      dayUse: campos.dayUse.valor,
      passantes: campos.passantes.valor,
      jantarExtra: campos.jantarExtra.valor,
      total: total.valor,
      observacao: item.observacao ?? null,
    });
  }

  if (linhas.length === 0) pendencias.add("Nenhuma linha com data reconhecível.");
  linhas.sort((a, b) => a.data.localeCompare(b.data));

  return { linhas, avisos: [...avisos], pendencias: [...pendencias], confianca: parsed.data.confianca ?? null };
}

function tipoImagem(buffer: Buffer): string | null {
  if (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length > 12 && buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

const PROMPT = `Você lê uma imagem (foto ou print) de um relatório/tabela de ocupação de hotel e devolve SOMENTE JSON válido.

Extraia exatamente o que está visível. Regras:
1. NUNCA invente linha, data ou número. Célula ilegível/ausente = null.
2. Zero impresso é zero; não confunda com célula vazia.
3. Datas: preserve o ano do documento no formato AAAA-MM-DD. Se não houver ano visível, devolva a data como está e registre em "avisos" que o ano não foi identificado.
4. Colunas possíveis: UH, PAX (adultos), CHD (crianças), total, chegadas, saídas, funcionários, refeições refeitório, eventos, visitantes, day use, passantes, jantar extra. Mapeie pelos títulos; se um título não existir, deixe null. "Refeições refeitório" é a quantidade de refeições servidas no refeitório diurno. "Day use" entra no almoço; passantes entram no almoço e jantar; jantar extra entra só no jantar.
5. Se houver coluna apenas "PAX" e também "CHD", PAX é adultos e CHD é crianças; o total é a soma quando impresso.
6. "confianca": 0 a 1.
7. "avisos": liste ambiguidades (coluna sem título, número rasurado, CHECK-IN etc.).

Formato:
{"linhas":[{"data":string|null,"adultos":number|null,"criancas":number|null,"uh":number|null,"chegadas":number|null,"saidas":number|null,"funcionarios":number|null,"refeicoesRefeitorio":number|null,"eventos":number|null,"visitantes":number|null,"dayUse":number|null,"passantes":number|null,"jantarExtra":number|null,"total":number|null,"observacao":string|null}],"avisos":[string],"confianca":number}`;

function extrairJson(texto: string): unknown {
  const limpo = texto.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const inicio = limpo.indexOf("{");
  const fim = limpo.lastIndexOf("}");
  if (inicio < 0 || fim <= inicio) throw new Error("A IA não devolveu JSON.");
  return JSON.parse(limpo.slice(inicio, fim + 1));
}

export async function interpretarOcupacaoImagem(
  tenantId: string,
  arquivo: { buffer: Buffer; nomeArquivo: string },
) {
  const ehPdf = arquivo.buffer.subarray(0, 5).toString("latin1") === "%PDF-";
  const mime = ehPdf ? "application/pdf" : tipoImagem(arquivo.buffer);
  if (!mime) throw new Error("Envie uma imagem PNG, JPG, WEBP ou um PDF.");
  if (arquivo.buffer.length > 10 * 1024 * 1024) throw new Error("Arquivo acima de 10 MB.");

  const resposta = ehPdf
    ? await callOpenAIFileExtraction(
        tenantId,
        "document_extraction",
        { buffer: arquivo.buffer, mimeType: mime, filename: arquivo.nomeArquivo },
        PROMPT,
        { maxTokens: 3000, model: "gpt-4.1-mini" },
      )
    : await callOpenAIImageExtraction(
        tenantId,
        "document_extraction",
        { buffer: arquivo.buffer, mimeType: mime },
        PROMPT,
        { maxTokens: 3000, model: "gpt-4.1-mini" },
      );
  const normalizado = normalizarLinhasOcupacao(extrairJson(resposta.content || ""));
  return {
    ...normalizado,
    meta: { tokensSaida: resposta.outputTokens, mimeType: mime },
  };
}
