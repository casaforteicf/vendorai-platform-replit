import { and, desc, eq } from "drizzle-orm";
import { db, generatedSitesTable } from "@workspace/db";
import {
  appendUtm,
  pieceCtaLabel,
  resolveAdDestination,
  siteMatchesCampaign,
  type MediaPlanCalendarItemShape,
  type MediaPlanCampaignShape,
  type PieceCta,
} from "@workspace/vendor-brain/media-plan-execution";
import { resolveWhatsappAdCtaUrl } from "./whatsapp-ad-cta.js";

let siteCache = new Map<string, Array<{ name: string; slug: string | null }>>();

async function publishedSites(tenantId: string) {
  const cached = siteCache.get(tenantId);
  if (cached) return cached;
  const rows = await db
    .select({ name: generatedSitesTable.name, slug: generatedSitesTable.siteSlug })
    .from(generatedSitesTable)
    .where(and(eq(generatedSitesTable.tenantId, tenantId), eq(generatedSitesTable.published, true)))
    .orderBy(desc(generatedSitesTable.createdAt))
    .limit(20);
  siteCache.set(tenantId, rows);
  return rows;
}

function siteUrl(slug: string | null | undefined): string | null {
  return slug ? `https://${slug}.appvendorai.com` : null;
}

/**
 * Resolve o destino do CTA de uma peça: WhatsApp (click-to-chat com UTM),
 * landing page publicada do tenant ou o site raiz. Nunca inventa URL.
 */
export async function resolvePieceCta(
  tenantId: string,
  input: {
    campaign?: MediaPlanCampaignShape | null;
    item: Pick<MediaPlanCalendarItemShape, "id" | "canal" | "tipo" | "temaSugerido">;
    medium?: "organic" | "paid";
  },
): Promise<PieceCta | null> {
  const campaign = input.campaign ?? null;
  const sites = await publishedSites(tenantId);
  const matchedSite = campaign
    ? sites.find((site) => siteMatchesCampaign(site, campaign.nome)) ?? null
    : sites[0] ?? null;
  const siteUrl = siteUrl(matchedSite?.slug);
  const destination = resolveAdDestination(
    campaign ?? ({ id: "plan", nome: "Plano", canais: [], objetivo: "", produtoServico: "", publico: "", oferta: "", mensagemCentral: "" } as MediaPlanCampaignShape),
    input.item,
    { hasLandingPage: Boolean(siteUrl) },
  );
  const medium = input.medium ?? "organic";

  if (destination === "whatsapp") {
    try {
      const url = await resolveWhatsappAdCtaUrl(tenantId, {
        utmCode: `${campaign?.id ?? "plano"}-${input.item.id}`.slice(0, 80),
        itemLabel: input.item.temaSugerido.slice(0, 90),
      });
      if (!/wa\.me|whatsapp\.com/i.test(url)) return null;
      return {
        label: pieceCtaLabel("whatsapp"),
        destination: "whatsapp",
        url: appendUtm(url, {
          source: input.item.canal,
          medium,
          campaign: campaign?.id ?? null,
          content: input.item.id,
        }),
      };
    } catch {
      return null;
    }
  }

  if (!siteUrl || !/appvendorai\.com$/i.test(new URL(siteUrl).host)) return null;
  const suffix = destination === "produto" ? "/produtos" : "";
  return {
    label: pieceCtaLabel(destination, campaign?.objetivo),
    destination,
    url: appendUtm(`${siteUrl}${suffix}`, {
      source: input.item.canal,
      medium,
      campaign: campaign?.id ?? null,
      content: input.item.id,
    }),
  };
}
