/**
 * Estado do material de uma peça — fonte única da verdade no servidor.
 *
 * Conceito (03/12/2026): a peça de marketing é produzida em três artefatos —
 * TEXTO, MÍDIA e VÍDEO (quando o formato é vídeo). Cada artefato tem estado
 * próprio e é o que decide qual passo ainda falta. Antes, a tela chutava o que
 * gerar e chamava o passo de vídeo mesmo quando já existia vídeo final — o que
 * devolvia "Este vídeo já é arquivo final" e parecia defeito sem explicação.
 *
 * Regras:
 *  - `texto`: existe copy (headline/apoio/CTA) na geração.
 *  - `midia`: existe imagem/arquivo principal na geração.
 *  - `video`: só se aplica a formato de vídeo E existe arquivo final.
 *  - `video` nunca é "pendente" em formato que não é vídeo (é "nao_aplicavel").
 *
 * Função pura: recebe o tipo da peça e o resultado da geração e responde o que
 * falta. Sem banco, sem efeito colateral — testável.
 */
import { isVideoCalendarType, finalVideoUrlFromGeneration } from "../services/content-final-media.js";
import { avaliarCopy } from "./copy-quality.js";

export type EtapaEstado = "pronto" | "pendente" | "nao_aplicavel";

export type MaterialPipeline = {
  isVideo: boolean;
  steps: {
    texto: { state: EtapaEstado; detail: string };
    midia: { state: EtapaEstado; detail: string };
    video: { state: EtapaEstado; detail: string };
  };
  /** Próximo passo a executar; null quando a peça está completa para revisão. */
  nextStep: "texto" | "midia" | "video" | null;
  /** Já existe vídeo final (evita chamar o montador de novo). */
  hasFinalVideo: boolean;
  /** Existe texto gravado, mesmo que reprovado pelo portão de qualidade. */
  textoTemCopy: boolean;
};

type Variation = Record<string, unknown>;

function variationsOf(generation: unknown): Variation[] {
  const result = (generation as { result?: unknown } | null)?.result;
  const variations = (result as { variations?: unknown } | null)?.variations;
  if (!Array.isArray(variations)) return [];
  return variations.filter((row): row is Variation => Boolean(row) && typeof row === "object" && !Array.isArray(row));
}

function nonEmpty(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function firstImage(variations: Variation[]): string {
  for (const row of variations) {
    const single = nonEmpty(row["imageUrl"]);
    if (single) return single;
    const list = Array.isArray(row["imageUrls"]) ? row["imageUrls"] : [];
    const found = list.map(nonEmpty).find(Boolean);
    if (found) return found;
  }
  return "";
}

function hasCopy(generation: unknown, variations: Variation[]): boolean {
  const design = (generation as { result?: { design?: Record<string, unknown> } } | null)?.result?.design;
  if (design && nonEmpty(design["headline"])) return true;
  return variations.some((row) => nonEmpty(row["caption"]) || nonEmpty(row["text"]));
}

export function resolverMaterialPipeline(input: {
  tipo: string | null | undefined;
  generation?: unknown;
  /** Texto gravado na peça (design/variação) para o portão de qualidade. */
  copy?: { headline?: string | null; supportingText?: string | null; cta?: string | null } | null;
  /** Tema do briefing, para detectar headline que só repete o enunciado. */
  tema?: string | null;
}): MaterialPipeline {
  const isVideo = isVideoCalendarType(input.tipo ?? "");
  // As funções de mídia final operam sobre o `result` da geração (não a linha).
  const result = (input.generation as { result?: unknown } | null)?.result ?? null;
  const variations = variationsOf(input.generation);
  const imageUrl = firstImage(variations);
  const videoUrl = finalVideoUrlFromGeneration(result as { variations?: unknown; automation?: unknown } | null);
  const existeCopy = hasCopy(input.generation, variations);
  // Qualidade faz parte do estado: artefato presente mas reprovado pelo portão
  // continua sendo passo pendente — senão a peça aparece "completa" com texto
  // vazio ("entenda as opções disponíveis") e ninguém é avisado.
  const copyAvaliada = input.copy
    ? avaliarCopy(
        {
          headline: input.copy.headline ?? "",
          supportingText: input.copy.supportingText ?? "",
          cta: input.copy.cta ?? "",
        },
        input.tema ?? undefined,
      )
    : null;
  const copyOk = existeCopy && (copyAvaliada ? copyAvaliada.ok : true);
  const midiaOk = Boolean(imageUrl) || Boolean(videoUrl);

  const texto = copyOk
    ? { state: "pronto" as const, detail: "Copy pronta e aprovada nos critérios de qualidade." }
    : copyAvaliada && existeCopy && !copyAvaliada.ok
      ? {
          state: "pendente" as const,
          detail: `Texto precisa melhorar: ${copyAvaliada.bloqueantes[0] ?? "não passou nos critérios"}.`,
        }
      : { state: "pendente" as const, detail: "A peça ainda não tem copy." };

  const midia = midiaOk
    ? { state: "pronto" as const, detail: videoUrl ? "Vídeo final disponível." : "Imagem da peça disponível." }
    : { state: "pendente" as const, detail: "Sem imagem/vídeo principal." };

  const video = !isVideo
    ? { state: "nao_aplicavel" as const, detail: "Formato não é vídeo." }
    : videoUrl
      ? { state: "pronto" as const, detail: "Vídeo final disponível." }
      : { state: "pendente" as const, detail: "Falta montar o vídeo." };

  const nextStep = !copyOk ? "texto" : !midiaOk ? "midia" : isVideo && !videoUrl ? "video" : null;

  return {
    isVideo,
    steps: { texto, midia, video },
    nextStep,
    hasFinalVideo: Boolean(videoUrl),
    textoTemCopy: existeCopy,
  };
}
