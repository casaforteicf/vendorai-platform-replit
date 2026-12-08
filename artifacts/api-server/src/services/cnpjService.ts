/**
 * Cmd 23 — Serviço de dados CNPJ e Meta Ad Library
 *
 * Fontes:
 *  - BrasilAPI (grátis): lookup de CNPJ individual
 *  - CNPJá (pago): busca em massa por CNAE + cidade + data  (requer CNPJ_API_KEY)
 *  - Meta Ad Library (grátis com INSTAGRAM_ACCESS_TOKEN): anunciantes ativos
 */

export interface CnpjCompany {
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string | null;
  cnaeCode: string;
  cnaeDescricao: string;
  cnaesSecundarios: Array<{ code: string; descricao: string }>;
  logradouro: string;
  numero: string;
  complemento: string | null;
  bairro: string;
  municipio: string;
  uf: string;
  cep: string;
  telefone: string | null;
  email: string | null;
  dataAbertura: string;
  porte: "MEI" | "ME" | "EPP" | "DEMAIS" | null;
  capitalSocial: number | null;
  situacao: string;
  socios: Array<{
    nome: string;
    qualificacao: string;
    dataNascimento?: string;
  }>;
  enderecoCompleto: string;
}

export interface MetaAdResult {
  pageId: string;
  pageName: string;
  snapshotUrl: string | null;
  startDate: string | null;
}

// ── Helpers ────────────────────────────────────────────────────────────────

export function normalizeCnpj(raw: string): string {
  return raw.replace(/\D/g, "");
}

export function normalizeName(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Build a LinkedIn search URL for a company's decision-maker */
export function buildLinkedInSearchUrl(razaoSocial: string, cidade: string): string {
  const q = encodeURIComponent(`"${razaoSocial}" ${cidade} dono OR sócio OR gerente OR diretor`);
  return `https://www.linkedin.com/search/results/people/?keywords=${q}`;
}

// ── BrasilAPI — single CNPJ lookup (free, no key) ──────────────────────────

async function parseBrasilApiResponse(data: Record<string, unknown>): Promise<CnpjCompany> {
  const cnpj = String(data.cnpj ?? "").replace(/\D/g, "");
  const razaoSocial = String(data.razao_social ?? "");
  const nomeFantasia = data.nome_fantasia ? String(data.nome_fantasia) : null;
  const cnaeCode = String((data.cnae_fiscal ?? "")).toString().padStart(7, "0");
  const cnaeDescricao = String(data.cnae_fiscal_descricao ?? "");

  const cnaesSecundarios: CnpjCompany["cnaesSecundarios"] = [];
  if (Array.isArray(data.cnaes_secundarios)) {
    for (const c of data.cnaes_secundarios) {
      cnaesSecundarios.push({
        code: String((c as Record<string, unknown>).codigo ?? ""),
        descricao: String((c as Record<string, unknown>).descricao ?? ""),
      });
    }
  }

  const logradouro = String(data.logradouro ?? "");
  const numero = String(data.numero ?? "");
  const complemento = data.complemento ? String(data.complemento) : null;
  const bairro = String(data.bairro ?? "");
  const municipio = String(data.municipio ?? "");
  const uf = String(data.uf ?? "");
  const cep = String(data.cep ?? "").replace(/\D/g, "");

  const enderecoCompleto = [logradouro, numero, complemento, bairro, municipio, uf]
    .filter(Boolean)
    .join(", ");

  const socios: CnpjCompany["socios"] = [];
  if (Array.isArray(data.qsa)) {
    for (const s of data.qsa) {
      const sObj = s as Record<string, unknown>;
      socios.push({
        nome: String(sObj.nome_socio ?? sObj.nome ?? ""),
        qualificacao: String(sObj.qualificacao_socio ?? ""),
        dataNascimento: sObj.data_entrada_sociedade ? String(sObj.data_entrada_sociedade) : undefined,
      });
    }
  }

  let porte: CnpjCompany["porte"] = null;
  const porteStr = String(data.porte ?? "").toUpperCase();
  if (porteStr.includes("MEI")) porte = "MEI";
  else if (porteStr.includes("MICROEMPRESA") || porteStr === "ME") porte = "ME";
  else if (porteStr.includes("PEQUENA") || porteStr === "EPP") porte = "EPP";
  else if (porteStr.includes("DEMAIS") || porteStr.includes("MEDIO") || porteStr.includes("GRANDE")) porte = "DEMAIS";

  const capitalSocial = data.capital_social ? Number(data.capital_social) : null;
  const situacao = String(data.descricao_situacao_cadastral ?? data.situacao_cadastral ?? "ATIVA");

  // Phone: BrasilAPI returns ddd_telefone_1
  let telefone: string | null = null;
  const ddd = String(data.ddd_telefone_1 ?? "").replace(/\D/g, "");
  if (ddd.length >= 10) telefone = `+55${ddd}`;
  else if (ddd) telefone = ddd;

  const email = data.email ? String(data.email) : null;
  const dataAbertura = String(data.data_inicio_atividade ?? data.abertura ?? "");

  return {
    cnpj, razaoSocial, nomeFantasia, cnaeCode, cnaeDescricao,
    cnaesSecundarios, logradouro, numero, complemento, bairro, municipio,
    uf, cep, telefone, email, dataAbertura, porte, capitalSocial,
    situacao, socios, enderecoCompleto,
  };
}

/**
 * Converte o payload do ReceitaWS para o formato "Receita" usado pelo parser.
 * O ReceitaWS é a última alternativa quando BrasilAPI/minhareceita bloqueiam
 * o IP do servidor (já aconteceu em produção: 403/429).
 */
function receitaWsToReceitaPayload(data: Record<string, unknown>): Record<string, unknown> {
  const atividade = Array.isArray(data.atividade_principal)
    ? (data.atividade_principal[0] as Record<string, unknown> | undefined)
    : undefined;
  const secundarias = Array.isArray(data.atividades_secundarias)
    ? (data.atividades_secundarias as Array<Record<string, unknown>>)
    : [];
  const telefone = String(data.telefone ?? "").replace(/\D/g, "");
  return {
    cnpj: String(data.cnpj ?? ""),
    razao_social: String(data.nome ?? ""),
    nome_fantasia: data.fantasia ? String(data.fantasia) : null,
    cnae_fiscal: String(atividade?.code ?? "").replace(/\D/g, ""),
    cnae_fiscal_descricao: String(atividade?.text ?? ""),
    cnaes_secundarios: secundarias.map((item) => ({
      codigo: String(item.code ?? "").replace(/\D/g, ""),
      descricao: String(item.text ?? ""),
    })),
    descricao_tipo_de_logradouro: "",
    logradouro: String(data.logradouro ?? ""),
    numero: String(data.numero ?? ""),
    complemento: data.complemento ? String(data.complemento) : null,
    bairro: String(data.bairro ?? ""),
    municipio: String(data.municipio ?? ""),
    uf: String(data.uf ?? ""),
    cep: String(data.cep ?? "").replace(/\D/g, ""),
    ddd_telefone_1: telefone,
    email: data.email ? String(data.email) : null,
    data_inicio_atividade: String(data.abertura ?? ""),
    porte: String(data.porte ?? ""),
    capital_social: data.capital_social ? Number(String(data.capital_social).replace(/\./g, "").replace(",", ".")) : null,
    descricao_situacao_cadastral: String(data.situacao ?? ""),
    qsa: Array.isArray(data.qsa)
      ? (data.qsa as Array<Record<string, unknown>>).map((socio) => ({
        nome_socio: String(socio.nome ?? ""),
        qualificacao_socio: String(socio.qual ?? ""),
      }))
      : [],
  };
}

/** Converte o payload da publica.cnpj.ws (estrutura própria) para o formato Receita. */
function publicaCnpjToReceitaPayload(data: Record<string, unknown>): Record<string, unknown> {
  const estabelecimento = (data.estabelecimento ?? {}) as Record<string, unknown>;
  const atividade = (estabelecimento.atividade_principal ?? {}) as Record<string, unknown>;
  const secundarias = Array.isArray(estabelecimento.atividades_secundarias)
    ? (estabelecimento.atividades_secundarias as Array<Record<string, unknown>>)
    : [];
  const cidade = (estabelecimento.cidade ?? {}) as Record<string, unknown>;
  const estado = (estabelecimento.estado ?? {}) as Record<string, unknown>;
  const porte = (data.porte ?? {}) as Record<string, unknown>;
  const socios = Array.isArray(data.socios) ? (data.socios as Array<Record<string, unknown>>) : [];
  return {
    cnpj: String(estabelecimento.cnpj ?? data.cnpj_raiz ?? ""),
    razao_social: String(data.razao_social ?? ""),
    nome_fantasia: estabelecimento.nome_fantasia ? String(estabelecimento.nome_fantasia) : null,
    cnae_fiscal: String(atividade.subclasse ?? "").replace(/\D/g, ""),
    cnae_fiscal_descricao: String(atividade.descricao ?? ""),
    cnaes_secundarios: secundarias.map((item) => ({
      codigo: String(item.subclasse ?? item.id ?? "").replace(/\D/g, ""),
      descricao: String(item.descricao ?? ""),
    })),
    descricao_tipo_de_logradouro: String(estabelecimento.tipo_logradouro ?? ""),
    logradouro: String(estabelecimento.logradouro ?? ""),
    numero: String(estabelecimento.numero ?? ""),
    complemento: estabelecimento.complemento ? String(estabelecimento.complemento) : null,
    bairro: String(estabelecimento.bairro ?? ""),
    municipio: String(cidade.nome ?? ""),
    uf: String(estado.sigla ?? ""),
    cep: String(estabelecimento.cep ?? "").replace(/\D/g, ""),
    ddd_telefone_1: `${String(estabelecimento.ddd1 ?? "")}${String(estabelecimento.telefone1 ?? "")}`.replace(/\D/g, ""),
    email: estabelecimento.email ? String(estabelecimento.email) : null,
    data_inicio_atividade: String(estabelecimento.data_inicio_atividade ?? ""),
    porte: String(porte.descricao ?? ""),
    capital_social: data.capital_social != null ? Number(data.capital_social) : null,
    descricao_situacao_cadastral: String(estabelecimento.situacao_cadastral ?? ""),
    qsa: socios.map((socio) => ({
      nome_socio: String(socio.nome ?? ""),
      qualificacao_socio: String((socio.qualificacao_socio as Record<string, unknown> | undefined)?.descricao ?? ""),
    })),
  };
}

type CnpjSource = {
  id: string;
  url: (clean: string) => string;
  parse: (data: Record<string, unknown>) => Record<string, unknown>;
};

/**
 * Fontes gratuitas, em ordem de preferência. A BrasilAPI bloqueia o IP de
 * produção (403) e às vezes responde 429; minhareceita usa o mesmo formato e
 * respondeu 200 no mesmo IP. As duas seguintes existem para o serviço não
 * depender de uma única fonte.
 */
const CNPJ_SOURCES: CnpjSource[] = [
  { id: "brasilapi", url: (clean) => `https://brasilapi.com.br/api/cnpj/v1/${clean}`, parse: (data) => data },
  { id: "minhareceita", url: (clean) => `https://minhareceita.org/${clean}`, parse: (data) => data },
  { id: "receitaws", url: (clean) => `https://receitaws.com.br/v1/cnpj/${clean}`, parse: receitaWsToReceitaPayload },
  { id: "publica-cnpj-ws", url: (clean) => `https://publica.cnpj.ws/cnpj/${clean}`, parse: publicaCnpjToReceitaPayload },
];

async function fetchCnpjFromSource(source: CnpjSource, clean: string): Promise<CnpjCompany | null> {
  const res = await fetch(source.url(clean), {
    headers: { "Accept": "application/json" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) return null;
  const raw = await res.json() as Record<string, unknown>;
  if (String(raw["status"] ?? "").toUpperCase() === "ERROR") return null;
  const parsed = await parseBrasilApiResponse(source.parse(raw));
  return parsed.razaoSocial ? parsed : null;
}

/**
 * Consulta o CNPJ na Receita usando fontes públicas gratuitas em cascata.
 * Devolve também qual fonte respondeu para o chamador registrar procedência.
 */
export async function resolveCompanyByCnpj(cnpj: string): Promise<{ company: CnpjCompany; source: string } | null> {
  const clean = normalizeCnpj(cnpj);
  if (clean.length !== 14) return null;

  for (const source of CNPJ_SOURCES) {
    try {
      const company = await fetchCnpjFromSource(source, clean);
      if (company) return { company, source: source.id };
    } catch {
      // Fonte fora do ar/bloqueada: tenta a próxima.
    }
  }
  return null;
}

export async function getCompanyByCnpj(cnpj: string): Promise<CnpjCompany | null> {
  const resolved = await resolveCompanyByCnpj(cnpj);
  return resolved?.company ?? null;
}

// ── CNPJá API — bulk CNAE search (requires CNPJ_API_KEY) ──────────────────

export interface CnpjSearchParams {
  cnae: string;
  uf?: string;
  municipio?: string;
  aberturaDias?: number;
  porte?: "MEI" | "ME" | "EPP" | "DEMAIS";
  limit?: number;
}

export interface CnpjSearchResult {
  empresas: CnpjCompany[];
  total: number;
  apiKeyRequired: boolean;
}

export async function searchByCnae(params: CnpjSearchParams): Promise<CnpjSearchResult> {
  const apiKey = process.env.CNPJ_API_KEY;

  if (!apiKey) {
    return { empresas: [], total: 0, apiKeyRequired: true };
  }

  const limit = params.limit ?? 20;
  const url = new URL("https://api.cnpja.com/office");
  url.searchParams.set("cnae_principal", params.cnae.replace(/\D/g, ""));
  if (params.uf) url.searchParams.set("state", params.uf);
  if (params.municipio) url.searchParams.set("city", params.municipio);
  if (params.aberturaDias) {
    const since = new Date();
    since.setDate(since.getDate() - params.aberturaDias);
    url.searchParams.set("opening_date_start", since.toISOString().split("T")[0]);
  }
  if (params.porte) url.searchParams.set("company_size", params.porte);
  url.searchParams.set("status", "ATIVA");
  url.searchParams.set("limit", String(limit));

  try {
    const res = await fetch(url.toString(), {
      headers: { Authorization: apiKey, "Accept": "application/json" },
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`CNPJá API error ${res.status}: ${errText}`);
    }

    const json = await res.json() as {
      data?: Array<Record<string, unknown>>;
      total?: number;
      count?: number;
    };

    const raw = json.data ?? [];
    const empresas: CnpjCompany[] = [];

    for (const item of raw) {
      // CNPJá returns nested structure
      const company = (item.company ?? item) as Record<string, unknown>;
      const office = (item.office ?? item) as Record<string, unknown>;

      const cnpj = String(office.taxId ?? item.cnpj ?? "").replace(/\D/g, "");
      if (!cnpj) continue;

      // Try BrasilAPI for full data if CNPJá doesn't have it
      const merged: Record<string, unknown> = {
        cnpj,
        razao_social: company.name ?? office.name ?? item.razao_social,
        nome_fantasia: office.alias ?? item.nome_fantasia,
        cnae_fiscal: (office.mainActivity as Record<string, unknown>)?.code ?? item.cnae_fiscal,
        cnae_fiscal_descricao: (office.mainActivity as Record<string, unknown>)?.text ?? item.cnae_fiscal_descricao,
        logradouro: (office.address as Record<string, unknown>)?.street ?? item.logradouro,
        numero: (office.address as Record<string, unknown>)?.number ?? item.numero,
        municipio: (office.address as Record<string, unknown>)?.city ?? item.municipio,
        uf: (office.address as Record<string, unknown>)?.state ?? item.uf,
        cep: (office.address as Record<string, unknown>)?.zip ?? item.cep,
        ddd_telefone_1: item.telefone,
        email: item.email,
        data_inicio_atividade: office.startDate ?? item.data_abertura ?? item.data_inicio_atividade,
        porte: (company.size as Record<string, unknown>)?.description ?? item.porte,
        capital_social: company.equity ?? item.capital_social,
        descricao_situacao_cadastral: (office.status as Record<string, unknown>)?.description ?? "ATIVA",
        qsa: item.qsa ?? [],
        bairro: (office.address as Record<string, unknown>)?.district ?? item.bairro,
        complemento: (office.address as Record<string, unknown>)?.complement ?? item.complemento,
        cnaes_secundarios: item.cnaes_secundarios ?? [],
      };

      try {
        empresas.push(await parseBrasilApiResponse(merged));
      } catch {
        // skip malformed entry
      }
    }

    return {
      empresas,
      total: json.total ?? json.count ?? empresas.length,
      apiKeyRequired: false,
    };
  } catch (err) {
    if ((err as Error).message?.includes("apiKeyRequired") || (err as NodeJS.ErrnoException).code === "ENOTFOUND") {
      return { empresas: [], total: 0, apiKeyRequired: true };
    }
    throw err;
  }
}

// ── Meta Ad Library — anunciantes ativos ──────────────────────────────────

export async function searchMetaAds(
  searchTerms: string,
  accessToken: string,
  limit = 10,
): Promise<{ ads: MetaAdResult[]; hasAds: boolean }> {
  try {
    const url = new URL("https://graph.facebook.com/v21.0/ads_archive");
    url.searchParams.set("access_token", accessToken);
    url.searchParams.set("search_terms", searchTerms);
    url.searchParams.set("ad_reached_countries", "BR");
    url.searchParams.set("ad_active_status", "ACTIVE");
    url.searchParams.set("fields", "page_name,ad_snapshot_url,ad_delivery_start_time");
    url.searchParams.set("limit", String(limit));

    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(8_000),
    });

    if (!res.ok) return { ads: [], hasAds: false };

    const json = await res.json() as { data?: Array<Record<string, unknown>> };
    const data = json.data ?? [];

    const ads: MetaAdResult[] = data.map((d) => ({
      pageId: String(d.page_id ?? ""),
      pageName: String(d.page_name ?? ""),
      snapshotUrl: d.ad_snapshot_url ? String(d.ad_snapshot_url) : null,
      startDate: d.ad_delivery_start_time ? String(d.ad_delivery_start_time) : null,
    }));

    return { ads, hasAds: ads.length > 0 };
  } catch {
    return { ads: [], hasAds: false };
  }
}

/** Check if a company has active Meta ads (used during enrichment) */
export async function checkHasMetaAds(nomeEmpresa: string): Promise<boolean> {
  const token = process.env.INSTAGRAM_ACCESS_TOKEN;
  if (!token) return false;
  const result = await searchMetaAds(nomeEmpresa, token, 3);
  return result.hasAds;
}

/** Check if company exists on Google Places (basic name+city presence check) */
export async function checkGooglePresence(
  nomeEmpresa: string,
  cidade: string,
  placesApiKey?: string,
): Promise<boolean> {
  const key = placesApiKey ?? process.env.GOOGLE_PLACES_API_KEY;
  if (!key) return false;

  try {
    const query = encodeURIComponent(`${nomeEmpresa} ${cidade}`);
    const url = `https://places.googleapis.com/v1/places:searchText`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "places.displayName",
      },
      body: JSON.stringify({ textQuery: query, maxResultCount: 1 }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return false;
    const json = await res.json() as { places?: unknown[] };
    return Array.isArray(json.places) && json.places.length > 0;
  } catch {
    return false;
  }
}
