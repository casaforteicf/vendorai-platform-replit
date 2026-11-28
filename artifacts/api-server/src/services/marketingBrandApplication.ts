import { and, eq, sql } from "drizzle-orm";
import { db, contentGenerationsTable, mediaProjectsTable, tenantsTable } from "@workspace/db";
import { ObjectStorageService } from "../lib/objectStorage.js";
import { captureGeneratedMedia } from "./media-library.js";
import { renderMarketingCreative } from "./marketingCreativeFrame.js";

async function readImage(url: string): Promise<Buffer> {
  let target = url;
  if (target.startsWith("/api/storage/objects/")) target = target.slice("/api/storage".length);
  if (target.startsWith("/objects/")) {
    target = await new ObjectStorageService().getObjectEntitySignedUrl(target, 120);
  }
  const response = await fetch(target);
  if (!response.ok) throw new Error(`Falha ao ler imagem (${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Aplica a camada de marca nas imagens de uma geração recém-produzida, sem
 * clique. É determinística (sharp), não consome IA e só roda uma vez por
 * variação (imageStyled). Falha aqui nunca invalida a peça original.
 */
export async function applyBrandToGeneration(input: {
  tenantId: string;
  generationId: string;
  userId?: string | null;
}): Promise<{ applied: boolean; imageUrls: string[] }> {
  const [generation] = await db
    .select({ id: contentGenerationsTable.id, type: contentGenerationsTable.type, result: contentGenerationsTable.result })
    .from(contentGenerationsTable)
    .where(and(eq(contentGenerationsTable.id, input.generationId), eq(contentGenerationsTable.tenantId, input.tenantId)))
    .limit(1);
  if (!generation) return { applied: false, imageUrls: [] };

  const result = (generation.result ?? {}) as Record<string, unknown>;
  const variations = Array.isArray(result["variations"])
    ? result["variations"] as Array<Record<string, unknown>>
    : [];
  if (variations.length === 0) return { applied: false, imageUrls: [] };
  if (variations.some((variation) => Boolean(variation["videoUrl"]) || Boolean(variation["scenes"]))) {
    return { applied: false, imageUrls: [] }; // vídeo tem fluxo próprio
  }

  const design = (result["design"] ?? {}) as Record<string, string | undefined>;
  const audit = (result["contextAudit"] ?? {}) as { visualBrief?: Record<string, string | null>; calendarItemId?: string };
  const brief = audit.visualBrief ?? {};
  const headline = design.headline || brief["productName"] || brief["message"] || "";
  const cta = design.cta || brief["offer"] || "Saiba mais";
  if (!headline) return { applied: false, imageUrls: [] };

  const [tenant] = await db
    .select({ name: tenantsTable.name, nomeEmpresa: tenantsTable.nomeEmpresa, corPrimaria: tenantsTable.corPrimaria, logoUrl: tenantsTable.logoUrl })
    .from(tenantsTable)
    .where(eq(tenantsTable.id, input.tenantId))
    .limit(1);
  const brandName = tenant?.nomeEmpresa?.trim() || tenant?.name?.trim() || "";
  const brandColor = design.brandColor || tenant?.corPrimaria || "#A78BFA";

  let logo: Buffer | null = null;
  if (tenant?.logoUrl) logo = await readImage(tenant.logoUrl).catch(() => null);

  const calendarItemId = audit.calendarItemId ?? "";
  const [project] = calendarItemId
    ? await db.select({ id: mediaProjectsTable.id }).from(mediaProjectsTable)
        .where(and(eq(mediaProjectsTable.tenantId, input.tenantId), sql`${mediaProjectsTable.context}->>'calendarItemId' = ${calendarItemId}`))
        .limit(1)
    : [];

  const firstVariation = variations[0] ?? {};
  const originalUrls = (Array.isArray(firstVariation["originalImageUrls"]) && (firstVariation["originalImageUrls"] as string[]).length > 0
    ? firstVariation["originalImageUrls"] as string[]
    : Array.isArray(firstVariation["imageUrls"]) && (firstVariation["imageUrls"] as string[]).length > 0
      ? firstVariation["imageUrls"] as string[]
      : firstVariation["imageUrl"] ? [String(firstVariation["imageUrl"])] : []
  ).filter(Boolean);
  if (originalUrls.length === 0 || firstVariation["imageStyled"]) {
    return { applied: false, imageUrls: originalUrls };
  }

  const format = generation.type === "stories" ? "stories" : originalUrls.length > 1 ? "carousel" : "feed";
  const styledUrls: string[] = [];
  for (const url of originalUrls.slice(0, 6)) {
    const source = await readImage(url);
    const rendered = await renderMarketingCreative({ source, format, brandName, headline, cta, brandColor, logo });
    const captured = await captureGeneratedMedia({
      tenantId: input.tenantId,
      userId: input.userId ?? null,
      title: `${headline} — peça com marca`,
      operation: "marketing_brand_auto",
      buffer: rendered,
      mimeType: "image/jpeg",
      type: "image",
      originalFilename: `${generation.id}-${styledUrls.length + 1}.jpg`,
      kind: format === "stories" ? "story" : "feed",
      projectId: project?.id,
      metadata: { source: "auto_brand", contentGenerationId: generation.id, calendarItemId, headline, cta },
    });
    styledUrls.push(`/api/storage${captured.storageUrl}`);
  }

  const nextVariations = [...variations];
  nextVariations[0] = {
    ...firstVariation,
    imageStyled: true,
    framed: true,
    originalImageUrl: firstVariation["originalImageUrl"] ?? firstVariation["imageUrl"],
    originalImageUrls: originalUrls,
    imageUrl: styledUrls[0],
    imageUrls: styledUrls.length > 1 ? styledUrls : undefined,
    design: { headline, cta, brandColor, appliedAt: new Date().toISOString(), auto: true },
  };
  await db.update(contentGenerationsTable).set({
    result: { ...result, variations: nextVariations } as never,
  }).where(and(eq(contentGenerationsTable.id, generation.id), eq(contentGenerationsTable.tenantId, input.tenantId)));

  return { applied: true, imageUrls: styledUrls };
}
