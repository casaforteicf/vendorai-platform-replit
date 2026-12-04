import { callOpenAI } from "../lib/ai-gateway.js";
import { collapseRepeatedSegments } from "../lib/text-sanity.js";
import { modeloDeCopy } from "../lib/content-generation.js";

/**
 * Geração de copy (headline, apoio e CTA) com IA para uma peça do Plano de Mídia.
 *
 * Usada em dois momentos:
 * - automática, logo após produzir a peça (worker/tela), para a revisão já abrir
 *   com texto pronto;
 * - sob demanda, no botão "Gerar texto com IA" da revisão.
 *
 * O contexto é sempre a campanha exata do item (sem fallback para outra
 * campanha). Falha de IA nunca deve derrubar a produção de mídia: o chamador
 * decide se ignora ou propaga.
 */

export interface MarketingCopyCampaign {
  nome?: string | null;
  objetivo?: string | null;
  produtoServico?: string | null;
  publico?: string | null;
  regiao?: string | null;
  oferta?: string | null;
  mensagemCentral?: string | null;
  kpiPrincipal?: string | null;
  provas?: string[] | null;
  objecoes?: string[] | null;
  diferencial?: string | null;
  tomDeVoz?: string | null;
}

export interface MarketingCopyItem {
  temaSugerido?: string | null;
  canal?: string | null;
  tipo?: string | null;
  dataAgendada?: string | null;
}

export interface MarketingCopy {
  headline: string;
  supportingText: string;
  cta: string;
}

const SYSTEM_PROMPT = `Você é redator sênior de marketing de uma agência, especialista em anúncio de resposta direta.
Escreva copy pronta para publicação, específica para a campanha, o canal e o tema recebidos.
Regras: português do Brasil, sem inventar preços/prazos/dados, sem emoji, sem hashtag,
sem repetir o enunciado do briefing. Responda SOMENTE JSON válido no formato:
{"headline": "...", "supportingText": "...", "cta": "..."}

Como escrever (foco em venda, não em descrição):
- Comece pelo produto/serviço concreto do briefing e por um benefício que o cliente sente
  (ex.: "Pacotes 2027 no AJ Termas com lazer incluso para a família").
- Traga o diferencial real citado no briefing (localização, estrutura, atendimento, condição).
- Se houver oferta/CTA no briefing, use a mesma promessa no texto.
- PROIBIDO: frases genéricas de enchimento como "Entenda as opções", "Saiba mais sobre",
  "Descubra tudo sobre", "conheça nossas soluções", "o que faz a diferença na sua escolha".
- Nada de clichê ("qualidade e compromisso", "satisfação garantida", "venha conferir").

- headline: até 70 caracteres, com produto + benefício; verbo ou número quando existir.
- supportingText: 1 a 2 frases (até 140 caracteres), com diferencial concreto e sem repetir a headline.
- cta: 3 a 6 palavras no imperativo, específico da oferta (ex.: "Reserve seu pacote", "Peça o orçamento").`;

function copyField(value: unknown, maxLength: number): string {
  return typeof value === "string"
    ? collapseRepeatedSegments(value).slice(0, maxLength).trim()
    : "";
}

export function normalizeMarketingCopy(parsed: { headline?: unknown; supportingText?: unknown; cta?: unknown }): MarketingCopy | null {
  const headline = copyField(parsed.headline, 80);
  const supportingText = copyField(parsed.supportingText, 140);
  const cta = copyField(parsed.cta, 60);
  if (!headline || !cta) return null;
  return { headline, supportingText, cta };
}

export async function generateMarketingCopy(input: {
  tenantId: string;
  campaign: MarketingCopyCampaign | null | undefined;
  item: MarketingCopyItem;
  temperature?: number;
}): Promise<MarketingCopy | null> {
  const campaign = input.campaign;
  const context = [
    `Tema da peça: ${input.item.temaSugerido ?? ""}`,
    `Canal: ${input.item.canal ?? ""}`,
    `Formato: ${input.item.tipo ?? ""}`,
    input.item.dataAgendada ? `Data prevista: ${input.item.dataAgendada}` : "",
    campaign?.nome ? `Campanha: ${campaign.nome}` : "",
    campaign?.objetivo ? `Objetivo: ${campaign.objetivo}` : "",
    campaign?.produtoServico ? `Produto/serviço: ${campaign.produtoServico}` : "",
    campaign?.publico ? `Público: ${campaign.publico}` : "",
    campaign?.regiao ? `Região: ${campaign.regiao}` : "",
    campaign?.oferta ? `Oferta: ${campaign.oferta}` : "",
    campaign?.mensagemCentral ? `Mensagem central: ${campaign.mensagemCentral}` : "",
    campaign?.kpiPrincipal ? `KPI principal: ${campaign.kpiPrincipal}` : "",
    campaign?.diferencial ? `Diferencial: ${campaign.diferencial}` : "",
    campaign?.tomDeVoz ? `Tom de voz: ${campaign.tomDeVoz}` : "",
    campaign?.provas?.length ? `Provas reais (use uma, sem inventar): ${campaign.provas.slice(0, 3).join(" | ")}` : "",
    campaign?.objecoes?.length ? `Objeções a responder: ${campaign.objecoes.slice(0, 3).join(" | ")}` : "",
  ].filter(Boolean).join("\n");

  const result = await callOpenAI(input.tenantId, "content_generator", [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: context },
  ], {
    model: modeloDeCopy(),
    temperature: input.temperature ?? 0.8,
    maxTokens: 400,
    responseFormat: { type: "json_object" },
  });

  const raw = result.content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  return normalizeMarketingCopy(JSON.parse(raw) as { headline?: unknown; supportingText?: unknown; cta?: unknown });
}
