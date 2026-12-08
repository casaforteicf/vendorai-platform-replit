import { acquireBrowserLease } from "./browser-fleet.js";

export type MapsCompany = {
  nome: string;
  endereco: string | null;
  telefone: string | null;
  site: string | null;
  url: string | null;
};

function limparEndereco(valor: string | null): string | null {
  if (!valor) return null;
  const limpo = valor
    .replace(/\s*(Aberto|Fechado|Abre às|Fecha às|Abre|Fecha)\b.*$/i, "")
    .replace(/[,;\s]+$/, "")
    .trim();
  return limpo || null;
}

export type MapsScrapeResult = {
  source: "google_maps";
  query: string;
  results: MapsCompany[];
};

/**
 * Coleta empresas do Google Maps usando o browser fleet (puppeteer/CDP).
 * Não depende da Places API; usada como fonte alternativa quando a chave
 * oficial não está configurada.
 */
export async function scrapeGoogleMaps(input: {
  atividade: string;
  localidade: string;
  maxResults?: number;
}): Promise<MapsScrapeResult> {
  const maxResults = Math.min(Math.max(Number(input.maxResults ?? 10) || 10, 1), 20);
  const query = `${input.atividade} em ${input.localidade}`.replace(/\s+/g, " ").trim();
  const lease = await acquireBrowserLease();
  let page: Awaited<ReturnType<typeof lease.browser.newPage>> | null = null;
  try {
    page = await lease.browser.newPage();
    await page.goto(`https://www.google.com/maps/search/${encodeURIComponent(query)}?hl=pt-BR`, {
      waitUntil: "domcontentloaded",
      timeout: 45_000,
    });
    await page.waitForSelector('a[href*="/maps/place/"]', { timeout: 20_000 }).catch(() => null);
    for (let i = 0; i < 4; i += 1) {
      await page.evaluate(() => {
        const feed = document.querySelector('div[role="feed"]');
        if (feed) feed.scrollBy(0, 1400);
        else window.scrollBy(0, 1400);
      }).catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 900));
    }
    const results = await page.evaluate((max) => {
      const anchors = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/maps/place/"]'));
      const vistos = new Set<string>();
      const saida: Array<{ nome: string; endereco: string | null; telefone: string | null; site: string | null; url: string | null }> = [];
      for (const anchor of anchors) {
        const href = anchor.href;
        if (!href || vistos.has(href)) continue;
        vistos.add(href);
        const card = (anchor.closest('div[role="feed"] > div') ?? anchor.parentElement?.parentElement ?? anchor.parentElement) as HTMLElement | null;
        const texto = (card?.innerText ?? anchor.getAttribute("aria-label") ?? "").replace(/\s+/g, " ").trim();
        const nome = (anchor.getAttribute("aria-label") ?? texto.split("·")[0] ?? "").trim();
        if (!nome) continue;
        const endereco = texto.match(/(?:R\.|Rua|Av\.|Avenida|Rod\.|Rodovia|Estrada|Travessa|Alameda|Praça|Servidão)[^·]{3,140}/)?.[0]?.trim() ?? null;
        const telefone = texto.match(/\(?\d{2}\)?\s?\d{4,5}[-\s]?\d{4}/)?.[0]?.trim() ?? null;
        saida.push({ nome, endereco, telefone, site: null, url: href });
        if (saida.length >= max) break;
      }
      return saida;
    }, maxResults);
    return {
      source: "google_maps",
      query,
      results: results.map((item) => ({ ...item, endereco: limparEndereco(item.endereco) })),
    };
  } finally {
    if (page) await page.close().catch(() => undefined);
    lease.release();
  }
}
