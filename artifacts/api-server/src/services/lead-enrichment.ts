/**
 * Enriquecimento de lead: busca dados públicos de CNPJ, site, Google e Instagram.
 *
 * Contexto real medido em produção (08/12/2026), que define as escolhas:
 *  - GOOGLE_PLACES_API_KEY existe, mas a API responde 403 PERMISSION_DENIED;
 *    por isso o Google Places é tentado e, quando falha, a descoberta do site
 *    cai para busca no Google pelo browser fleet (serviço que já roda na VPS).
 *  - A BrasilAPI bloqueia o IP de produção (403/429); o CNPJ usa fontes em
 *    cascata (ver cnpjService.resolveCompanyByCnpj).
 *  - O Instagram público não entrega perfil sem login; o enriquecimento
 *    identifica o perfil (handle/URL) a partir do site/busca e deixa claro
 *    que métricas do perfil exigem a conexão do Instagram do tenant.
 *
 * Nada aqui grava no banco: devolve o que encontrou para o usuário revisar no
 * formulário antes de salvar.
 */
import { resolveCompanyByCnpj, type CnpjCompany } from "./cnpjService.js";
import { fetchRenderedPage } from "./browser-fetch.js";
import {
  extractSiteSignals,
  instagramHandleFromUrl,
  isFreeMailDomain,
  isOfficialSiteCandidate,
  normalizePhoneBr,
  pickOfficialSite,
  type SiteSignals,
} from "../lib/lead-enrichment-extract.js";

export type EnrichmentSourceId = "cnpj" | "google" | "google_web" | "site" | "instagram";

export type EnrichmentSourceStatus = {
  id: EnrichmentSourceId;
  label: string;
  status: "ok" | "empty" | "unavailable" | "error";
  detail?: string;
};

export type LeadEnrichmentFields = {
  empresa?: string;
  cnpj?: string;
  telefone?: string;
  email?: string;
  endereco?: string;
  websiteUrl?: string;
  logoUrl?: string;
  instagramHandle?: string;
  instagramUrl?: string;
  objetivo?: string;
};

export type LeadEnrichmentResult = {
  generatedAt: string;
  sources: EnrichmentSourceStatus[];
  fields: LeadEnrichmentFields;
  extraFields: Array<{ key: string; value: string }>;
  evidence: Array<{ label: string; value: string; source: string }>;
};

export type LeadEnrichmentInput = {
  empresa?: string | null;
  cnpj?: string | null;
  endereco?: string | null;
  websiteUrl?: string | null;
  instagramHandle?: string | null;
};

type LogLike = { warn?: (obj: unknown, msg?: string) => void; info?: (obj: unknown, msg?: string) => void };

const FETCH_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml",
  "Accept-Language": "pt-BR,pt;q=0.9",
};

const GOOGLE_TIMEOUT_MS = 20_000;

function clean(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function digits(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "");
}

function stripHandle(value: string | null | undefined): string | null {
  const raw = clean(value).replace(/^@+/, "").replace(/^https?:\/\/(?:www\.)?instagram\.com\//i, "").replace(/\/.*$/, "");
  if (!/^[A-Za-z0-9._]{2,30}$/.test(raw)) return null;
  return raw;
}

function normalizeSiteUrl(value: string | null | undefined): string | null {
  const raw = clean(value);
  if (!raw) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function formatAddress(company: CnpjCompany): string {
  return [
    [company.logradouro, company.numero].filter(Boolean).join(", "),
    company.complemento,
    company.bairro,
    [company.municipio, company.uf].filter(Boolean).join(" - "),
    company.cep ? `CEP ${company.cep.replace(/^(\d{5})(\d{3})$/, "$1-$2")}` : null,
  ].filter(Boolean).join(", ");
}

function queryLocal(company: CnpjCompany | null, endereco: string | null): string {
  if (company?.municipio) return [company.municipio, company.uf].filter(Boolean).join(" - ");
  const fromAddress = clean(endereco).match(/([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ.'\s]{2,40})\s*[-/]\s*([A-Z]{2})\b/);
  if (fromAddress) return `${fromAddress[1]!.trim()} - ${fromAddress[2]}`;
  return clean(endereco);
}

/** Google Places (New) — só responde quando a chave tem permissão no projeto. */
async function fetchGooglePlace(input: {
  empresa: string;
  local: string;
}): Promise<{ name?: string; address?: string; phone?: string; website?: string; rating?: number; reviews?: number } | null> {
  const apiKey = process.env["GOOGLE_PLACES_API_KEY"];
  if (!apiKey) return null;
  const query = [input.empresa, input.local].filter(Boolean).join(" ");
  const response = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": "places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.websiteUri,places.rating,places.userRatingCount",
      "Referer": process.env["FRONTEND_APP_URL"] ?? "https://app.appvendorai.com",
    },
    body: JSON.stringify({ textQuery: query, languageCode: "pt-BR", maxResultCount: 1 }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    const status = text.match(/"status"\s*:\s*"([A-Z_]+)"/)?.[1];
    throw new Error(status ? `Google Places ${status}` : `Google Places HTTP ${response.status}`);
  }
  const data = await response.json() as {
    places?: Array<{
      displayName?: { text?: string };
      formattedAddress?: string;
      nationalPhoneNumber?: string;
      websiteUri?: string;
      rating?: number;
      userRatingCount?: number;
    }>;
  };
  const place = data.places?.[0];
  if (!place) return null;
  return {
    name: place.displayName?.text,
    address: place.formattedAddress,
    phone: place.nationalPhoneNumber,
    website: place.websiteUri,
    rating: place.rating,
    reviews: place.userRatingCount,
  };
}

function googleRedirectTarget(href: string): string | null {
  try {
    const url = new URL(href);
    if (!/(^|\.)google\./.test(url.hostname)) return href;
    const target = url.searchParams.get("q") ?? url.searchParams.get("url");
    return target && /^https?:\/\//.test(target) ? target : null;
  } catch {
    return null;
  }
}

/**
 * Busca no Google pelo browser fleet (sem API paga e sem chave).
 * Usa o mesmo motor que já renderiza páginas/PDF na VPS. Se o Google devolver
 * página de consentimento/captcha, simplesmente não há resultado — o chamador
 * segue sem site, em vez de inventar.
 */
async function searchGoogle(query: string): Promise<Array<{ text: string; href: string }>> {
  const url = `https://www.google.com/search?q=${encodeURIComponent(query)}&hl=pt-BR&gl=br&num=20`;
  const page = await fetchRenderedPage({ url, timeoutMs: GOOGLE_TIMEOUT_MS, maxTextChars: 4_000 });
  return page.links
    .map((link) => ({ text: link.text, href: googleRedirectTarget(link.href) ?? "" }))
    .filter((link) => Boolean(link.href))
    .filter((link) => isOfficialSiteCandidate(link.href) || /instagram\.com\//i.test(link.href));
}

async function fetchWebsiteHtml(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, { headers: FETCH_HEADERS, redirect: "follow", signal: AbortSignal.timeout(9_000) });
    if (!response.ok) return null;
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType && !/text\/html|application\/xhtml/i.test(contentType)) return null;
    const html = await response.text();
    return html.slice(0, 500_000);
  } catch {
    return null;
  }
}

function contactPageUrl(html: string, baseUrl: string): string | null {
  for (const match of html.match(/href\s*=\s*["']([^"']+)["']/gi) ?? []) {
    const href = match.replace(/^href\s*=\s*["']/i, "").replace(/["']$/, "");
    if (!/contato|fale-conosco|sobre|quem-somos/i.test(href)) continue;
    try {
      const absolute = new URL(href, baseUrl);
      if (absolute.origin === new URL(baseUrl).origin) return absolute.toString();
    } catch {
      // href inválido: ignora.
    }
  }
  return null;
}

async function fetchSiteSignals(websiteUrl: string): Promise<{ signals: SiteSignals; finalUrl: string } | null> {
  const html = await fetchWebsiteHtml(websiteUrl);
  if (!html) return null;
  let signals = extractSiteSignals(html, websiteUrl);
  const needsContact = !signals.instagramHandle || signals.emails.length === 0 || signals.phones.length === 0;
  const contact = needsContact ? contactPageUrl(html, websiteUrl) : null;
  if (contact) {
    const contactHtml = await fetchWebsiteHtml(contact);
    if (contactHtml) {
      const extra = extractSiteSignals(contactHtml, contact);
      signals = {
        ...signals,
        emails: Array.from(new Set([...signals.emails, ...extra.emails])).slice(0, 5),
        phones: Array.from(new Set([...signals.phones, ...extra.phones])).slice(0, 5),
        instagramHandle: signals.instagramHandle ?? extra.instagramHandle,
        logoUrl: signals.logoUrl ?? extra.logoUrl,
        description: signals.description ?? extra.description,
        socials: { ...extra.socials, ...signals.socials },
      };
    }
  }
  return { signals, finalUrl: websiteUrl };
}

function domainFromEmail(email: string | null): string | null {
  const domain = email?.split("@")[1]?.toLowerCase().trim();
  if (!domain || isFreeMailDomain(domain)) return null;
  return domain;
}

/**
 * Junta tudo o que foi encontrado em campos prontos para o formulário.
 * Só preenche o que tem evidência; o front escolhe quais campos vazios aplicar.
 */
export async function enrichLead(input: LeadEnrichmentInput, log?: LogLike): Promise<LeadEnrichmentResult> {
  const sources: EnrichmentSourceStatus[] = [];
  const evidence: LeadEnrichmentResult["evidence"] = [];
  const fields: LeadEnrichmentFields = {};
  const cnpjDigits = digits(input.cnpj).slice(0, 14);
  const empresaInput = clean(input.empresa);
  const enderecoInput = clean(input.endereco) || null;

  // ── 1. CNPJ (Receita) ────────────────────────────────────────────────────
  let company: CnpjCompany | null = null;
  if (cnpjDigits.length === 14) {
    const resolved = await resolveCompanyByCnpj(cnpjDigits);
    if (resolved) {
      company = resolved.company;
      sources.push({ id: "cnpj", label: "Receita Federal (CNPJ)", status: "ok", detail: `fonte: ${resolved.source}` });
      evidence.push({ source: "cnpj", label: "Razão social", value: company.razaoSocial });
      if (company.nomeFantasia) evidence.push({ source: "cnpj", label: "Nome fantasia", value: company.nomeFantasia });
      evidence.push({ source: "cnpj", label: "Situação cadastral", value: company.situacao });
      if (company.cnaeDescricao) evidence.push({ source: "cnpj", label: "Atividade principal", value: company.cnaeDescricao });
      if (company.municipio) evidence.push({ source: "cnpj", label: "Município/UF", value: `${company.municipio}/${company.uf}` });
    } else {
      sources.push({
        id: "cnpj",
        label: "Receita Federal (CNPJ)",
        status: "error",
        detail: "Nenhuma fonte pública respondeu para este CNPJ. Confira os dígitos e tente novamente.",
      });
    }
  } else {
    sources.push({
      id: "cnpj",
      label: "Receita Federal (CNPJ)",
      status: "empty",
      detail: cnpjDigits ? "CNPJ precisa ter 14 dígitos." : "Informe o CNPJ para buscar razão social, CNAE, endereço e telefone.",
    });
  }

  const empresa = company?.nomeFantasia || company?.razaoSocial || empresaInput;

  // ── 2. Google ────────────────────────────────────────────────────────────
  let place: Awaited<ReturnType<typeof fetchGooglePlace>> = null;
  if (empresa) {
    try {
      place = await fetchGooglePlace({ empresa, local: queryLocal(company, enderecoInput) });
      if (place) {
        sources.push({ id: "google", label: "Google Places", status: "ok" });
        if (place.rating != null) {
          evidence.push({
            source: "google",
            label: "Avaliação Google",
            value: `${place.rating.toFixed(1)}★${place.reviews != null ? ` (${place.reviews} avaliações)` : ""}`,
          });
        }
        if (place.address) evidence.push({ source: "google", label: "Endereço Google", value: place.address });
      } else {
        sources.push({ id: "google", label: "Google Places", status: "empty", detail: "Nenhuma empresa encontrada com esse nome." });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha no Google Places";
      sources.push({
        id: "google",
        label: "Google Places",
        status: "unavailable",
        detail: `${message}. A descoberta de site segue pela busca do Google.`,
      });
      log?.warn?.({ err: error }, "lead-enrichment: Google Places indisponível");
    }
  } else {
    sources.push({ id: "google", label: "Google Places", status: "empty", detail: "Informe o nome da empresa." });
  }

  // ── 3. Site oficial ──────────────────────────────────────────────────────
  let websiteUrl = normalizeSiteUrl(input.websiteUrl) ?? normalizeSiteUrl(place?.website ?? null);
  let siteSource: string | null = websiteUrl ? (input.websiteUrl ? "site informado" : "Google Places") : null;
  const emailDomainSite = normalizeSiteUrl(domainFromEmail(company?.email ?? null));
  if (!websiteUrl && emailDomainSite) {
    websiteUrl = emailDomainSite;
    siteSource = "domínio do e-mail do CNPJ";
  }

  let searchLinks: Array<{ text: string; href: string }> = [];
  if (empresa && !websiteUrl) {
    const searchedFor = [empresa, queryLocal(company, enderecoInput), "site oficial instagram"].filter(Boolean).join(" ");
    try {
      searchLinks = await searchGoogle(searchedFor);
      const picked = pickOfficialSite(searchLinks, empresa);
      if (picked) {
        websiteUrl = picked;
        siteSource = "busca no Google";
        sources.push({ id: "google_web", label: "Busca no Google", status: "ok", detail: "site oficial localizado" });
      } else {
        sources.push({
          id: "google_web",
          label: "Busca no Google",
          status: searchLinks.length > 0 ? "empty" : "unavailable",
          detail: searchLinks.length > 0
            ? "Nenhum site oficial confiável entre os resultados."
            : "O Google não devolveu resultados utilizáveis (consentimento/captcha).",
        });
      }
    } catch (error) {
      sources.push({
        id: "google_web",
        label: "Busca no Google",
        status: "error",
        detail: "A busca pelo navegador falhou agora. Tente novamente ou informe a URL do site.",
      });
      log?.warn?.({ err: error }, "lead-enrichment: busca Google pelo browser falhou");
    }
  }

  let signals: SiteSignals | null = null;
  if (websiteUrl) {
    const site = await fetchSiteSignals(websiteUrl);
    if (site) {
      signals = site.signals;
      sources.push({ id: "site", label: "Site oficial", status: "ok", detail: siteSource ?? undefined });
      if (signals.description) {
        evidence.push({ source: "site", label: "Descrição do site", value: signals.description.slice(0, 300) });
      }
      if (signals.emails[0]) evidence.push({ source: "site", label: "E-mail no site", value: signals.emails[0] });
      if (signals.phones[0]) evidence.push({ source: "site", label: "Telefone no site", value: signals.phones[0] });
    } else {
      sources.push({
        id: "site",
        label: "Site oficial",
        status: "error",
        detail: `Não foi possível abrir ${websiteUrl} (site fora do ar ou bloqueando robôs).`,
      });
    }
  } else {
    sources.push({
      id: "site",
      label: "Site oficial",
      status: "empty",
      detail: "Site não encontrado — informe a URL ou o CNPJ para tentar de novo.",
    });
  }

  // ── 4. Instagram ─────────────────────────────────────────────────────────
  const handleFromInput = stripHandle(input.instagramHandle);
  const handleFromSite = signals?.instagramHandle ?? null;
  const handleFromSearch = searchLinks
    .map((link) => instagramHandleFromUrl(link.href))
    .find((handle): handle is string => Boolean(handle)) ?? null;
  const instagramHandle = handleFromInput ?? handleFromSite ?? handleFromSearch;
  if (instagramHandle) {
    sources.push({
      id: "instagram",
      label: "Instagram",
      status: "ok",
      detail: handleFromInput ? "perfil informado" : handleFromSite ? "link no site" : "busca no Google",
    });
    evidence.push({ source: "instagram", label: "Perfil no Instagram", value: `@${instagramHandle}` });
  } else {
    sources.push({
      id: "instagram",
      label: "Instagram",
      status: "empty",
      detail: "Perfil não localizado no site/busca. Informe o @ para registrar (métricas exigem conectar o Instagram do tenant).",
    });
  }

  // ── 5. Campos ────────────────────────────────────────────────────────────
  if (empresa) fields.empresa = empresa;
  if (company) fields.cnpj = company.cnpj.replace(/\D/g, "");
  const telefone = place?.phone ?? company?.telefone ?? signals?.phones[0] ?? null;
  if (telefone) fields.telefone = normalizePhoneBr(telefone) ?? clean(telefone);
  const email = company?.email ?? signals?.emails[0] ?? null;
  if (email) fields.email = email;
  const endereco = place?.address ?? (company ? formatAddress(company) : null);
  if (endereco) fields.endereco = endereco;
  if (websiteUrl) fields.websiteUrl = websiteUrl;
  if (signals?.logoUrl) fields.logoUrl = signals.logoUrl;
  if (instagramHandle) {
    fields.instagramHandle = instagramHandle;
    fields.instagramUrl = `https://instagram.com/${instagramHandle}`;
  }
  const objetivoParts = [
    company?.cnaeDescricao ? `Atividade: ${company.cnaeDescricao}` : "",
    signals?.description ? signals.description : "",
  ].filter(Boolean);
  if (objetivoParts.length > 0) fields.objetivo = objetivoParts.join(" — ").slice(0, 400);

  // ── 6. Dados adicionais (metadata do lead) ───────────────────────────────
  const extraFields: Array<{ key: string; value: string }> = [];
  const pushExtra = (key: string, value: string | number | null | undefined) => {
    const text = clean(String(value ?? ""));
    if (text) extraFields.push({ key, value: text.slice(0, 500) });
  };
  if (company) {
    pushExtra("cnpj_razao_social", company.razaoSocial);
    pushExtra("cnpj_situacao", company.situacao);
    pushExtra("cnpj_cnae", [company.cnaeCode, company.cnaeDescricao].filter(Boolean).join(" - "));
    pushExtra("cnpj_porte", company.porte);
    pushExtra("cnpj_abertura", company.dataAbertura);
    pushExtra("cnpj_capital_social", company.capitalSocial != null ? `R$ ${company.capitalSocial.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : null);
    if (company.socios.length > 0) {
      pushExtra("cnpj_socios", company.socios.slice(0, 3).map((socio) => socio.nome).filter(Boolean).join("; "));
    }
  }
  if (place?.rating != null) {
    pushExtra("google_avaliacao", `${place.rating.toFixed(1)}★${place.reviews != null ? ` (${place.reviews})` : ""}`);
  }
  if (place?.address) pushExtra("google_endereco", place.address);
  if (instagramHandle) pushExtra("instagram_perfil", `@${instagramHandle}`);
  const foundSources = sources.filter((source) => source.status === "ok").map((source) => source.label);
  pushExtra("fontes_enriquecimento", foundSources.join(" · "));
  pushExtra("enriquecido_em", new Date().toISOString());

  return {
    generatedAt: new Date().toISOString(),
    sources,
    fields,
    extraFields,
    evidence: evidence.filter((item) => clean(item.value)),
  };
}
