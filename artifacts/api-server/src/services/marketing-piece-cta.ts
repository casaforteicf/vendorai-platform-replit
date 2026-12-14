import { and, desc, eq } from "drizzle-orm";
import { businessProfilesTable, db, generatedSitesTable } from "@workspace/db";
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

let tenantNameCache = new Map<string, string | null>();
async function tenantName(tenantId: string): Promise<string | null> {
  if (tenantNameCache.has(tenantId)) return tenantNameCache.get(tenantId) ?? null;
  const [profile] = await db
    .select({ nomeFantasia: businessProfilesTable.nomeFantasia, razaoSocial: businessProfilesTable.razaoSocial })
    .from(businessProfilesTable)
    .where(eq(businessProfilesTable.tenantId, tenantId))
    .limit(1);
  const name = profile?.nomeFantasia?.trim() || profile?.razaoSocial?.trim() || null;
  tenantNameCache.set(tenantId, name);
  return name;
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
  const brandName = await tenantName(tenantId);
  const candidates = [campaign?.nome, campaign?.produtoServico, brandName].filter((value): value is string => Boolean(value?.trim()));
  const matchedSite = sites.find((site) => candidates.some((candidate) => siteMatchesCampaign(site, candidate)))
    ?? (sites.length === 1 ? sites[0]! : null);
  const landingPageUrl = siteUrl(matchedSite?.slug);
  const destination = resolveAdDestination(
    campaign ?? ({ id: "plan", nome: "Plano", canais: [], objetivo: "", produtoServico: "", publico: "", oferta: "", mensagemCentral: "" } as MediaPlanCampaignShape),
    input.item,
    { hasLandingPage: Boolean(landingPageUrl) },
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

  // Formulário de lead (Meta/Google): se a campanha declara a URL, ela manda —
  // vale para anúncio e também para orgânico (link da bio/story apontando ao form).
  // Sem URL validada, não inventamos destino: cai para landing/WhatsApp abaixo.
  {
    const bruto = String(campaign?.formularioUrl ?? "").trim();
    if (/^https:\/\//i.test(bruto)) {
      try {
        const parsed = new URL(bruto);
        const hostOk = /(^|\.)(facebook|fb|instagram|google|googleapis|forms\.gle|g\.co|docs\.google)\./i.test(`${parsed.hostname}.`);
        if (hostOk) {
          return {
            label: pieceCtaLabel("formulario_lead", campaign?.objetivo),
            destination,
            url: appendUtm(parsed.toString(), {
              source: input.item.canal,
              medium,
              campaign: campaign?.id ?? null,
              content: input.item.id,
            }),
          };
        }
      } catch {
        return null;
      }
    }
  }

  if (!landingPageUrl || !/appvendorai\.com$/i.test(new URL(landingPageUrl).host)) return null;
  const suffix = destination === "produto" ? "/produtos" : "";
  return {
    label: pieceCtaLabel(destination, campaign?.objetivo),
    destination,
    url: appendUtm(`${landingPageUrl}${suffix}`, {
      source: input.item.canal,
      medium,
      campaign: campaign?.id ?? null,
      content: input.item.id,
    }),
  };
}
