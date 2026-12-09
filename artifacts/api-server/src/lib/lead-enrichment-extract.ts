/**
 * Extração de sinais públicos de um site, usada no enriquecimento do lead.
 *
 * Fica separado do I/O (fetch, browser, banco) para poder ser testado sem rede.
 * Regras: nada de inventar dado — quando o site não traz o campo, devolve null.
 */

export interface SiteSignals {
  title: string | null;
  description: string | null;
  logoUrl: string | null;
  emails: string[];
  phones: string[];
  instagramHandle: string | null;
  socials: Record<string, string>;
}

/** Links internos do Instagram que não são nome de perfil. */
const INSTAGRAM_RESERVED = new Set([
  "p", "reel", "reels", "tv", "stories", "story", "explore", "accounts", "share",
  "invite", "developer", "legal", "about", "help", "privacy", "terms", "directory",
  "ar", "em", "blog", "press", "api", "web", "s", "challenge", "session", "oauth",
]);

/** Provedores de e-mail gratuitos: não servem para descobrir o domínio do site. */
const FREE_MAIL_DOMAINS = new Set([
  "gmail.com", "hotmail.com", "outlook.com", "live.com", "yahoo.com", "yahoo.com.br",
  "icloud.com", "bol.com.br", "uol.com.br", "terra.com.br", "ig.com.br", "globo.com",
  "msn.com", "protonmail.com", "proton.me", "aol.com", "zoho.com", "yandex.com",
]);

/** Domínios que aparecem nos resultados de busca mas não são o site da empresa. */
const NOT_OFFICIAL_HOSTS = [
  "instagram.com", "facebook.com", "linkedin.com", "youtube.com", "youtu.be",
  "tiktok.com", "twitter.com", "x.com", "whatsapp.com", "wa.me", "pinterest.com",
  "google.com", "google.com.br", "bing.com", "duckduckgo.com", "mercadolivre.com.br",
  "olx.com.br", "yelp.com", "tripadvisor.com", "tripadvisor.com.br", "apontador.com.br",
  "solutudo.com.br", "telelistas.net", "guiamais.com.br", "cnpj.biz", "econodata.com.br",
  "casadosdados.com.br", "jusbrasil.com.br", "receitaws.com.br", "brasilapi.com.br",
  "ifood.com.br", "booking.com", "airbnb.com.br", "wikipedia.org", "blogspot.com",
  "wordpress.com", "enjoei.com.br", "shopee.com.br", "amazon.com.br", "americanas.com.br",
];

const EMAIL_JUNK_DOMAINS = ["sentry.io", "wixpress.com", "example.com", "domain.com", "email.com", "sentry-next.wixpress.com"];

export function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)));
}

function stripTags(value: string): string {
  return decodeHtmlEntities(value.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

export function absoluteUrl(raw: string | null | undefined, baseUrl: string): string | null {
  const value = (raw ?? "").trim();
  if (!value || value.startsWith("data:") || value.startsWith("javascript:")) return null;
  try {
    return new URL(value, baseUrl).toString();
  } catch {
    return null;
  }
}

export function instagramHandleFromUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!/(^|\.)instagram\.com$/i.test(parsed.hostname)) return null;
  const [first] = parsed.pathname.split("/").filter(Boolean);
  if (!first) return null;
  const handle = first.replace(/^@/, "").trim();
  if (!/^[A-Za-z0-9._]{2,30}$/.test(handle)) return null;
  if (INSTAGRAM_RESERVED.has(handle.toLowerCase())) return null;
  return handle;
}

export function isFreeMailDomain(domain: string): boolean {
  return FREE_MAIL_DOMAINS.has(domain.toLowerCase().trim());
}

/** Normaliza telefone brasileiro; devolve null quando não parece telefone. */
export function normalizePhoneBr(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  const local = digits.startsWith("55") && digits.length > 11 ? digits.slice(2) : digits;
  if (local.length !== 10 && local.length !== 11) return null;
  const ddd = Number(local.slice(0, 2));
  if (!Number.isFinite(ddd) || ddd < 11 || ddd > 99) return null;
  if (/^(\d)\1+$/.test(local)) return null;
  const rest = local.slice(2);
  const cut = rest.length - 4;
  return `(${local.slice(0, 2)}) ${rest.slice(0, cut)}-${rest.slice(cut)}`;
}

function metaContents(html: string, keys: string[]): string[] {
  const wanted = new Set(keys.map((key) => key.toLowerCase()));
  const values: string[] = [];
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = tag.match(/(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    if (!key || !wanted.has(key)) continue;
    const content = tag.match(/content\s*=\s*["']([^"']*)["']/i)?.[1];
    if (content) values.push(decodeHtmlEntities(content));
  }
  return values;
}

function linkHrefs(html: string): string[] {
  return (html.match(/href\s*=\s*["']([^"']+)["']/gi) ?? [])
    .map((tag) => tag.replace(/^href\s*=\s*["']/i, "").replace(/["']$/, ""))
    .map((href) => decodeHtmlEntities(href));
}

export function extractEmails(html: string): string[] {
  const candidates = [
    ...(html.match(/mailto:([^"'?>\s]+)/gi) ?? []).map((match) => match.replace(/^mailto:/i, "")),
    ...(html.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []),
  ];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const email = candidate.trim().toLowerCase().replace(/[.,;:]$/, "");
    const domain = email.split("@")[1] ?? "";
    if (!domain || EMAIL_JUNK_DOMAINS.includes(domain)) continue;
    if (/\.(png|jpe?g|gif|webp|svg|css|js)$/i.test(email)) continue;
    if (seen.has(email)) continue;
    seen.add(email);
  }
  return [...seen].slice(0, 5);
}

export function extractPhones(html: string): string[] {
  const telHrefs = linkHrefs(html)
    .filter((href) => /^tel:/i.test(href))
    .map((href) => href.replace(/^tel:/i, ""));
  const textPhones = stripTags(html).match(/\(?\d{2}\)?\s?9?\d{4}[-.\s]?\d{4}/g) ?? [];
  const seen = new Set<string>();
  for (const raw of [...telHrefs, ...textPhones]) {
    const phone = normalizePhoneBr(raw);
    if (phone) seen.add(phone);
  }
  return [...seen].slice(0, 5);
}

export function extractSiteSignals(html: string, baseUrl: string): SiteSignals {
  const title = stripTags(
    metaContents(html, ["og:title", "twitter:title"])[0] ?? html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "",
  );
  const description = stripTags(
    metaContents(html, ["og:description", "twitter:description"])[0]
    ?? metaContents(html, ["description"])[0]
    ?? "",
  );
  const logoCandidate = [
    ...metaContents(html, ["og:image", "og:image:secure_url", "twitter:image"]),
    ...(html.match(/<link\b[^>]*rel\s*=\s*["'][^"']*(?:apple-touch-icon|icon)[^"']*["'][^>]*>/gi) ?? [])
      .map((tag) => tag.match(/href\s*=\s*["']([^"']+)["']/i)?.[1] ?? ""),
  ].find(Boolean);

  const socials: Record<string, string> = {};
  let instagramHandle: string | null = null;
  for (const href of linkHrefs(html)) {
    const absolute = absoluteUrl(href, baseUrl);
    if (!absolute) continue;
    const host = new URL(absolute).hostname.toLowerCase();
    const handle = instagramHandleFromUrl(absolute);
    if (handle) {
      instagramHandle = instagramHandle ?? handle;
      socials["instagram"] = `https://instagram.com/${handle}`;
      continue;
    }
    if (/(^|\.)facebook\.com$/.test(host) && !socials["facebook"]) socials["facebook"] = absolute;
    if (/(^|\.)linkedin\.com$/.test(host) && !socials["linkedin"]) socials["linkedin"] = absolute;
    if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(host) && !socials["youtube"]) socials["youtube"] = absolute;
    if (/(^|\.)tiktok\.com$/.test(host) && !socials["tiktok"]) socials["tiktok"] = absolute;
    if (/(^|\.)wa\.me$|(^|\.)api\.whatsapp\.com$/.test(host) && !socials["whatsapp"]) socials["whatsapp"] = absolute;
  }

  return {
    title: title || null,
    description: description || null,
    logoUrl: absoluteUrl(logoCandidate, baseUrl),
    emails: extractEmails(html),
    phones: extractPhones(html),
    instagramHandle,
    socials,
  };
}

function normalizeTokens(value: string): string[] {
  const stop = new Set(["ltda", "me", "epp", "eireli", "sa", "s", "a", "de", "da", "do", "das", "dos", "e", "em", "the"]);
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !stop.has(token));
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function isOfficialSiteCandidate(url: string): boolean {
  const host = hostOf(url);
  if (!host) return false;
  return !NOT_OFFICIAL_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
}

/**
 * Escolhe o site oficial entre os links de um resultado de busca.
 * Prioriza domínio próprio (.com.br/.com) cujo host/nome contenha termo da
 * empresa; devolve null quando nenhum candidato é plausível (melhor não
 * preencher do que gravar o site errado).
 */
export function pickOfficialSite(links: Array<{ text: string; href: string }>, empresa: string): string | null {
  const tokens = normalizeTokens(empresa);
  if (tokens.length === 0) return null;

  const scored: Array<{ url: string; score: number }> = [];
  const seen = new Set<string>();
  for (const link of links) {
    if (!isOfficialSiteCandidate(link.href)) continue;
    const host = hostOf(link.href);
    if (!host) continue;
    if (seen.has(host)) continue;
    seen.add(host);
    const haystack = normalizeTokens(`${host.replace(/\./g, " ")} ${link.text}`).join(" ");
    const matches = tokens.filter((token) => haystack.includes(token)).length;
    let score = matches * 3;
    if (/\.com\.br$|\.com$/.test(host)) score += 1;
    if (/(^|\.)instagram\.com$/.test(host)) score -= 99;
    if (score <= 0) continue;
    scored.push({ url: new URL(link.href).origin, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.url ?? null;
}
