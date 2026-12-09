import { and, desc, eq, inArray } from "drizzle-orm";
import { db, mediaAssetsTable, tenantsTable, businessProfilesTable } from "@workspace/db";

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function isHotelMediaContext(...values: Array<string | null | undefined>): boolean {
  return /\b(?:ajhotel|aj[\s_-]+thermas|hotel\w*|hospitality|hospedagem|pousada|resort)\b/.test(normalize(values.filter(Boolean).join(" ")));
}

export async function tenantUsesHotelPhotos(tenantId: string): Promise<boolean> {
  const [[tenant], [profile]] = await Promise.all([
    db.select({ slug: tenantsTable.slug, name: tenantsTable.name, vertical: tenantsTable.vertical, secondary: tenantsTable.verticalSecundaria, company: tenantsTable.nomeEmpresa })
      .from(tenantsTable).where(eq(tenantsTable.id, tenantId)).limit(1),
    db.select({ vertical: businessProfilesTable.vertical, name: businessProfilesTable.nomeFantasia })
      .from(businessProfilesTable).where(eq(businessProfilesTable.tenantId, tenantId)).limit(1),
  ]);
  return isHotelMediaContext(tenantId, tenant?.slug, tenant?.name, tenant?.vertical, tenant?.secondary, tenant?.company, profile?.vertical, profile?.name);
}

function mediaUrl(value: string) {
  return value.startsWith("/objects/") ? `/api/storage${value}` : value;
}

export async function selectHotelLibraryPhotos(tenantId: string, theme: string, limit: number, preferred: string[] = []) {
  const assets = await db.select({
    url: mediaAssetsTable.storageUrl,
    filename: mediaAssetsTable.originalFilename,
    role: mediaAssetsTable.role,
    metadata: mediaAssetsTable.metadata,
  }).from(mediaAssetsTable).where(and(
    eq(mediaAssetsTable.tenantId, tenantId),
    eq(mediaAssetsTable.type, "image"),
    inArray(mediaAssetsTable.source, ["upload", "imported"]),
  )).orderBy(desc(mediaAssetsTable.createdAt));
  const preferredUrls = preferred.map(mediaUrl);
  const terms = [...new Set(normalize(theme).match(/[a-z0-9]{4,}/g) ?? [])];
  const ranked = assets.map((asset) => {
    const url = mediaUrl(asset.url);
    const searchable = normalize(`${asset.filename ?? ""} ${asset.role} ${JSON.stringify(asset.metadata)}`);
    const preferredIndex = preferredUrls.indexOf(url);
    return {
      url,
      preferredIndex: preferredIndex < 0 ? Infinity : preferredIndex,
      score: terms.filter((term) => searchable.includes(term)).length,
    };
  }).sort((a, b) => (a.preferredIndex !== b.preferredIndex ? a.preferredIndex - b.preferredIndex : b.score - a.score));
  return [...new Set(ranked.map(({ url }) => url).filter(Boolean))].slice(0, limit);
}

export const HOTEL_PHOTOS_REQUIRED = "Escolha fotos reais do hotel na Biblioteca de mídias.";
