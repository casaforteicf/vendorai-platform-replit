/**
 * P1 — auditoria Arqdor 03/12/2026 (ARQ-005).
 *
 * Custo estimado por imagem, em USD. São valores de referência (tabela pública
 * dos provedores) usados para *estimar* antes de executar; o custo real só é
 * preenchido quando o provedor devolve a cobrança (cost_actual_usd).
 * Ajustável por ambiente sem recompilar: ARQDOR_RENDER_COST_USD.
 */
const DEFAULT_COST_USD: Record<string, number> = {
  "gemini-3.1-flash-image": 0.039,
  "replicate-flux": 0.05,
  "gpt-image-1": 0.25,
};

export const DEFAULT_RENDER_COST_USD = DEFAULT_COST_USD;

export function estimateArchRenderCostUsd(
  motor: string,
  resolution: "2k" | "4k",
  env: NodeJS.ProcessEnv = process.env,
): number {
  const override = Number(env["ARQDOR_RENDER_COST_USD"]);
  const base = Number.isFinite(override) && override > 0
    ? override
    : DEFAULT_COST_USD[motor] ?? DEFAULT_COST_USD["gpt-image-1"]!;
  // 4K exige pós-processamento/upscale maior; fator explícito e conservador.
  const multiplier = resolution === "4k" ? 1.25 : 1;
  return Math.round(base * multiplier * 1e6) / 1e6;
}

export interface RenderDimensions {
  nativeWidth: number;
  nativeHeight: number;
  finalWidth: number;
  finalHeight: number;
  upscaled: boolean;
}

/**
 * Declara upscale somente quando o arquivo final é maior que a saída nativa do
 * provedor. Dimensões ausentes nunca viram "4K" por omissão.
 */
export function describeRenderDimensions(input: {
  nativeWidth: number;
  nativeHeight: number;
  finalWidth: number;
  finalHeight: number;
}): RenderDimensions {
  const nativeWidth = Math.max(0, Math.round(input.nativeWidth));
  const nativeHeight = Math.max(0, Math.round(input.nativeHeight));
  const finalWidth = Math.max(0, Math.round(input.finalWidth));
  const finalHeight = Math.max(0, Math.round(input.finalHeight));
  const upscaled = nativeWidth > 0 && nativeHeight > 0 &&
    (finalWidth > nativeWidth || finalHeight > nativeHeight);
  return { nativeWidth, nativeHeight, finalWidth, finalHeight, upscaled };
}
