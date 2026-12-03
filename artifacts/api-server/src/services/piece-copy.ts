import { desc, eq } from "drizzle-orm";
import { db, mediaPlansTable } from "@workspace/db";
import { callOpenAI } from "../lib/ai-gateway.js";
import { modeloDeCopy, temaSemRotulo } from "../lib/content-generation.js";
import { findCampaignForItem } from "@workspace/vendor-brain/media-plan-execution";

/**
 * Copy da peça ANTES da arte.
 *
 * Antes a peça era composta com `temaSugerido` (a pauta interna, tipo
 * "Educação: explicar critérios…") e só depois o operador pedia texto. Isso
 * produzia arte com título de pauta. Aqui a copy nasce primeiro e vira o texto
 * da peça.
 */
export type CopyDaPeca = { headline: string; supportingText: string; cta: string };

export async function gerarCopyDaPeca(input: {
  tenantId: string;
  item: { id: string; canal: string; tipo: string; temaSugerido: string; pilar?: string | null };
  calendarioId?: string | null;
}): Promise<CopyDaPeca | null> {
  const { tenantId, item } = input;

  const [plano] = await db
    .select({ conteudo: mediaPlansTable.conteudo })
    .from(mediaPlansTable)
    .where(eq(mediaPlansTable.tenantId, tenantId))
    .orderBy(desc(mediaPlansTable.createdAt))
    .limit(1);

  const campanhas = Array.isArray((plano?.conteudo as { campanhas?: unknown[] } | null)?.campanhas)
    ? ((plano?.conteudo as { campanhas: Array<Record<string, unknown>> }).campanhas ?? [])
    : [];
  const campanha = findCampaignForItem(
    campanhas.map((entrada) => ({ ...entrada, id: String(entrada["id"] ?? ""), nome: String(entrada["nome"] ?? "") })),
    { pilar: item.pilar ?? "", id: item.id },
  ) as Record<string, unknown> | null;

  const contexto = [
    `Canal: ${item.canal}`,
    `Formato: ${item.tipo}`,
    `Ângulo da peça: ${temaSemRotulo(item.temaSugerido)}`,
    campanha ? `Campanha: ${String(campanha["nome"] ?? "")}` : "",
    campanha ? `Produto/serviço: ${String(campanha["produtoServico"] ?? "")}` : "",
    campanha ? `Público: ${String(campanha["publico"] ?? "")}` : "",
    campanha ? `Oferta: ${String(campanha["oferta"] ?? "")}` : "",
    Array.isArray(campanha?.["provas"]) && (campanha["provas"] as unknown[]).length
      ? `Provas reais (use uma, sem inventar): ${(campanha["provas"] as unknown[]).slice(0, 3).join(" | ")}`
      : "",
    Array.isArray(campanha?.["objecoes"]) && (campanha["objecoes"] as unknown[]).length
      ? `Objeções a responder: ${(campanha["objecoes"] as unknown[]).slice(0, 3).join(" | ")}`
      : "",
    campanha && campanha["diferencial"] ? `Diferencial: ${String(campanha["diferencial"])}` : "",
  ].filter(Boolean).join("\n");

  const sistema = [
    "Você é redator de anúncios no Brasil. Escreva copy curta e comercial.",
    "Regras: headline até 70 caracteres com benefício concreto; apoio até 140 explicando o porquê; CTA até 4 palavras com verbo de ação.",
    "NUNCA invente preço, prazo, avaliação ou número que não esteja no contexto. Se não houver oferta, use um CTA de conversa (ex.: 'Tire sua dúvida no WhatsApp').",
    "Sem emoji. Sem clichê ('Descubra', 'Conheça'). Sem repetir o ângulo como título.",
    'Devolva JSON: {"headline":"...","supportingText":"...","cta":"..."}',
  ].join("\n");

  try {
    const resultado = await callOpenAI(tenantId, "content_generator", [
      { role: "system", content: sistema },
      { role: "user", content: contexto },
    ], {
      model: modeloDeCopy(),
      temperature: 0.85,
      maxTokens: 400,
      responseFormat: { type: "json_object" },
    });
    const limpo = resultado.content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
    const bruto = JSON.parse(limpo) as { headline?: unknown; supportingText?: unknown; cta?: unknown };
    const texto = (valor: unknown, max: number) => typeof valor === "string" ? valor.trim().slice(0, max) : "";
    const headline = texto(bruto.headline, 80);
    const supportingText = texto(bruto.supportingText, 160);
    const cta = texto(bruto.cta, 40);
    if (!headline || !cta) return null;
    return { headline, supportingText, cta };
  } catch {
    return null;
  }
}
