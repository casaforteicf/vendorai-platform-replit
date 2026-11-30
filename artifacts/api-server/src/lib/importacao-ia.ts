/**
 * Importação inteligente — leitura de qualquer arquivo pela IA existente.
 *
 * Usada como fallback (ou modo preferencial para PDF/foto) do importador
 * genérico. A IA classifica/extrai; o código abaixo normaliza para o MESMO
 * formato que a tela já revisa e que o `/confirmar` grava.
 *
 * Regras: nada é inventado; data sem ano vira pendência; quantidade ausente
 * fica nula e a linha é descartada com aviso; o retorno sempre traz `avisos`.
 */
import { callOpenAIFileExtraction, callOpenAIImageExtraction } from "./ai-gateway.js";

export type TipoImportacaoIA = "receitas" | "cardapios" | "ingredientes" | "briffing";

export type ResultadoIA = {
  itens: any[];
  avisos: string[];
  confianca: number | null;
  tipoDetectado?: string | null;
};

const SERVICOS = ["cafe_manha", "lanche_manha", "almoco", "lanche_tarde", "jantar", "refeitorio", "evento", "outro"] as const;

function normalizar(value: unknown): string {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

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

export function normalizarDataIA(valor: unknown): string | null {
  const bruto = String(valor ?? "").trim();
  if (!bruto) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(bruto)) return bruto;
  const br = bruto.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (!br) return null;
  const ano = br[3]!.length === 2 ? `20${br[3]}` : br[3]!;
  const dia = Number(br[1]);
  const mes = Number(br[2]);
  if (dia < 1 || dia > 31 || mes < 1 || mes > 12) return null;
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

function unidadeBase(valor: unknown, quantidade: number | null): { unidade: "g" | "ml" | "un"; quantidade: number | null; aviso: string | null } {
  const raw = normalizar(valor);
  if (raw === "kg" || raw === "quilo" || raw === "quilos") return { unidade: "g", quantidade: quantidade === null ? null : quantidade * 1000, aviso: null };
  if (raw === "l" || raw === "litro" || raw === "litros") return { unidade: "ml", quantidade: quantidade === null ? null : quantidade * 1000, aviso: null };
  if (raw === "g" || raw === "grama" || raw === "gramas") return { unidade: "g", quantidade, aviso: null };
  if (raw === "ml" || raw === "mililitro" || raw === "mililitros") return { unidade: "ml", quantidade, aviso: null };
  if (["un", "und", "unidade", "unidades", "pc", "pç", "peça", "peças"].includes(raw)) return { unidade: "un", quantidade, aviso: null };
  if (!raw) return { unidade: "un", quantidade, aviso: "unidade ausente" };
  return { unidade: "un", quantidade: null, aviso: `unidade "${valor}" não reconhecida` };
}

function servicoNormalizado(valor: unknown): (typeof SERVICOS)[number] | null {
  const raw = normalizar(valor);
  if (["cafe_manha", "cafe da manha", "café da manhã", "breakfast"].includes(raw)) return "cafe_manha";
  if (["lanche_manha", "lanche da manha", "manha"].includes(raw)) return "lanche_manha";
  if (["almoco", "almoço", "lunch"].includes(raw)) return "almoco";
  if (["lanche_tarde", "lanche da tarde", "tarde"].includes(raw)) return "lanche_tarde";
  if (["jantar", "dinner", "noite"].includes(raw)) return "jantar";
  if (["refeitorio", "refeitório", "colaboradores", "funcionarios"].includes(raw)) return "refeitorio";
  if (["evento", "eventos"].includes(raw)) return "evento";
  if (["outro", "outros"].includes(raw)) return "outro";
  return null;
}

const PROMPTS: Record<TipoImportacaoIA, string> = {
  briffing: `Extraia SOMENTE a tabela de ocupação/hóspedes/refeições do documento.
Responda JSON: {"itens":[{"data":"AAAA-MM-DD","servico":"cafe_manha|lanche_manha|almoco|lanche_tarde|jantar|refeitorio|evento|outro","ocupacao":number,"evento":string|null,"observacoes":string|null}],"avisos":[string],"confianca":0-1}
Regras: não invente ocupação. Se o documento for escala de funcionários, receita ou cardápio, devolva itens vazio e aviso "documento não parece ser ocupação". Datas sem ano = aviso e não invente. Ocupação geral do hotel sem serviço explícito = servico "outro"; só use "refeitorio" quando o documento citar colaboradores/refeitório.`,
  receitas: `Extraia a(s) receita(s)/ficha(s) técnica(s) do documento.
Responda JSON: {"itens":[{"nome":string,"rendimentoPorcoes":number|null,"modoPreparo":string|null,"insumos":[{"nome":string,"quantidade":number|null,"unidade":string|null,"fatorCorrecao":number|null,"observacao":string|null}]}],"avisos":[string],"confianca":0-1}
Regras: não invente ingrediente, peso ou rendimento. "a gosto"/medida caseira = quantidade null e observação. Preserve o modo de preparo.`,
  ingredientes: `Extraia a lista de produtos/ingredientes do documento.
Responda JSON: {"itens":[{"nome":string,"unidade":string|null,"precoUnitario":number|null,"categoria":string|null}],"avisos":[string],"confianca":0-1}
Regras: não invente preço. Preço ausente = null. Mantenha a unidade original.`,
  cardapios: `Extraia o(s) cardápio(s)/menu(s) do documento.
Responda JSON: {"itens":[{"nome":string,"data":"AAAA-MM-DD"|null,"servico":"cafe_manha|lanche_manha|almoco|lanche_tarde|jantar|refeitorio|evento|outro","itens":[{"receitaNome":string,"porcoesPorPax":number|null}]}],"avisos":[string],"confianca":0-1}
Regras: preserve os nomes dos pratos; não invente porções; data sem ano = aviso.`,
};

function extrairJson(texto: string): any {
  const limpo = texto.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const inicio = limpo.indexOf("{");
  const fim = limpo.lastIndexOf("}");
  if (inicio < 0 || fim <= inicio) throw new Error("A IA não devolveu JSON.");
  return JSON.parse(limpo.slice(inicio, fim + 1));
}

export function normalizarItens(tipo: TipoImportacaoIA, bruto: any): { itens: any[]; avisos: string[]; confianca: number | null; tipoDetectado: string | null } {
  const avisos: string[] = Array.isArray(bruto?.avisos) ? bruto.avisos.map((a: unknown) => String(a)).filter(Boolean) : [];
  const confianca = typeof bruto?.confianca === "number" ? bruto.confianca : null;
  const linhas = Array.isArray(bruto?.itens) ? bruto.itens : [];

  if (tipo === "briffing") {
    const itens = linhas.flatMap((item: any) => {
      const data = normalizarDataIA(item?.data);
      const servico = servicoNormalizado(item?.servico) ?? "outro";
      const ocupacao = numero(item?.ocupacao);
      if (!data) { avisos.push(`Linha sem data válida descartada (${item?.data ?? "—"}).`); return []; }
      if (ocupacao === null || ocupacao < 0) { avisos.push(`${data}: ocupação ausente/ilegível; linha descartada.`); return []; }
      return [{ data, servico, ocupacao: Math.round(ocupacao), evento: item?.evento ?? null, observacoes: item?.observacoes ?? null }];
    });
    return { itens, avisos, confianca, tipoDetectado: null };
  }

  if (tipo === "receitas") {
    const itens = linhas.flatMap((item: any) => {
      const nome = String(item?.nome ?? "").trim();
      const rendimento = numero(item?.rendimentoPorcoes);
      if (!nome) return [];
      const insumos = (Array.isArray(item?.insumos) ? item.insumos : []).flatMap((insumo: any) => {
        const nomeInsumo = String(insumo?.nome ?? "").trim();
        if (!nomeInsumo) return [];
        const qtd = numero(insumo?.quantidade);
        const conversao = unidadeBase(insumo?.unidade, qtd);
        if (conversao.aviso) avisos.push(`${nome} · ${nomeInsumo}: ${conversao.aviso}`);
        const porPorcao = conversao.quantidade !== null && rendimento && rendimento > 0
          ? Number((conversao.quantidade / rendimento).toFixed(4))
          : conversao.quantidade;
        if (porPorcao === null || porPorcao <= 0) {
          avisos.push(`${nome} · ${nomeInsumo}: quantidade ausente/zero; insumo não importado.`);
          return [];
        }
        const fator = numero(insumo?.fatorCorrecao);
        return [{
          nome: nomeInsumo,
          unidade: conversao.unidade,
          quantidadePorPorcao: porPorcao,
          fatorCorrecao: fator && fator > 0 ? fator : 1,
        }];
      });
      if (!rendimento || rendimento <= 0) { avisos.push(`${nome}: rendimento ausente; receita não importada.`); return []; }
      if (insumos.length === 0) { avisos.push(`${nome}: nenhum insumo com quantidade; receita não importada.`); return []; }
      return [{ nome, rendimentoPorcoes: rendimento, modoPreparo: item?.modoPreparo ?? "", insumos }];
    });
    return { itens, avisos, confianca, tipoDetectado: null };
  }

  if (tipo === "ingredientes") {
    const itens = linhas.flatMap((item: any) => {
      const nome = String(item?.nome ?? "").trim();
      if (!nome) return [];
      const quantidade = numero(item?.quantidade);
      const conversao = unidadeBase(item?.unidade, quantidade);
      const preco = numero(item?.precoUnitario);
      return [{
        nome,
        unidade: conversao.unidade,
        precoUnitario: preco === null ? null : String(preco),
        categoria: item?.categoria ?? null,
      }];
    });
    return { itens, avisos, confianca, tipoDetectado: null };
  }

  const itens = linhas.flatMap((item: any) => {
    const nome = String(item?.nome ?? "").trim();
    if (!nome) return [];
    const data = normalizarDataIA(item?.data);
    if (!data) { avisos.push(`${nome}: data ausente/ilegível; cardápio descartado.`); return []; }
    const servico = servicoNormalizado(item?.servico) ?? "outro";
    const pratos = (Array.isArray(item?.itens) ? item.itens : []).flatMap((prato: any) => {
      const receitaNome = String(prato?.receitaNome ?? prato?.nome ?? "").trim();
      if (!receitaNome) return [];
      const porcoes = numero(prato?.porcoesPorPax);
      return [{ receitaNome, porcoesPorPax: porcoes && porcoes > 0 ? porcoes : 1 }];
    });
    if (pratos.length === 0) { avisos.push(`${nome}: sem pratos reconhecidos; cardápio descartado.`); return []; }
    return [{ nome, data, servico, itens: pratos }];
  });
  return { itens, avisos, confianca, tipoDetectado: null };
}

export async function interpretarImportacaoIA(
  tenantId: string,
  tipo: TipoImportacaoIA,
  arquivo: { buffer: Buffer; filename: string; mimeType: string; texto?: string },
): Promise<ResultadoIA> {
  const prompt = PROMPTS[tipo];
  const instrucao = `${prompt}\n\nDocumento: ${arquivo.filename}. Responda SOMENTE o JSON.`;

  const resposta = arquivo.mimeType.startsWith("image/")
    ? await callOpenAIImageExtraction(tenantId, "document_extraction", { buffer: arquivo.buffer, mimeType: arquivo.mimeType }, instrucao, { maxTokens: 4000, model: "gpt-4.1-mini" })
    : arquivo.texto
      ? await callOpenAIFileExtraction(tenantId, "document_extraction", { buffer: Buffer.from(arquivo.texto, "utf8"), mimeType: "text/plain", filename: `${arquivo.filename}.txt` }, instrucao, { maxTokens: 4000, model: "gpt-4.1-mini" })
      : await callOpenAIFileExtraction(tenantId, "document_extraction", { buffer: arquivo.buffer, mimeType: arquivo.mimeType, filename: arquivo.filename }, instrucao, { maxTokens: 4000, model: "gpt-4.1-mini" });

  const bruto = extrairJson(resposta.content || "");
  const normalizado = normalizarItens(tipo, bruto);
  return { ...normalizado, itens: normalizado.itens.slice(0, 500) };
}

export function mimeDoArquivo(filename: string, buffer: Buffer): string {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  if (ext === "pdf" || buffer.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (ext === "png" || (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))) return "image/png";
  if (["jpg", "jpeg"].includes(ext) || (buffer[0] === 0xff && buffer[1] === 0xd8)) return "image/jpeg";
  if (ext === "webp") return "image/webp";
  if (ext === "docx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  return "text/plain";
}
