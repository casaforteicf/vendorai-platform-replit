function decodeComparableHtml(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'");
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function extractImageSources(html: string): string[] {
  const comparableHtml = decodeComparableHtml(html);
  const sources: string[] = [];
  const imageTagPattern = /<img\b[^>]*>/gi;
  const quotedSrcPattern = /\bsrc\s*=\s*(["'])(.*?)\1/i;
  const unquotedSrcPattern = /\bsrc\s*=\s*([^\s>]+)/i;

  for (const match of comparableHtml.matchAll(imageTagPattern)) {
    const tag = match[0];
    const quoted = tag.match(quotedSrcPattern);
    if (quoted?.[2]) {
      sources.push(quoted[2].trim());
      continue;
    }
    const unquoted = tag.match(unquotedSrcPattern);
    if (unquoted?.[1]) sources.push(unquoted[1].trim());
  }

  return sources;
}

export function normalizeRequiredImageUrls(images: readonly string[] | null | undefined): string[] {
  return [...new Set(
    (images ?? [])
      .map((url) => url.trim())
      .filter(Boolean),
  )];
}

export function findMissingRequiredImages(
  html: string,
  images: readonly string[] | null | undefined,
): string[] {
  const imageSources = new Set(extractImageSources(html));
  return normalizeRequiredImageUrls(images).filter((url) => !imageSources.has(url));
}

export function ensureRequiredImagesInHtml(
  html: string,
  images: readonly string[] | null | undefined,
  businessName = "Empresa",
): { html: string; injected: string[] } {
  const missing = findMissingRequiredImages(html, images);
  if (missing.length === 0) return { html, injected: [] };

  const safeBusinessName = escapeHtmlAttribute(businessName || "Empresa");
  const gallery = `\n<section data-vendorai-required-images="true" aria-label="Imagens fornecidas pelo cliente" style="padding:56px 24px;background:var(--bg-alt,#f8fafc)">\n  <div style="max-width:1120px;margin:0 auto">\n    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:18px">\n      ${missing.map((url, index) => `<figure style="margin:0;overflow:hidden;border-radius:var(--radius,12px);background:var(--bg,#fff)"><img src="${escapeHtmlAttribute(url)}" alt="${safeBusinessName} — imagem ${index + 1}" loading="lazy" style="display:block;width:100%;height:280px;object-fit:cover"></figure>`).join("\n      ")}\n    </div>\n  </div>\n</section>\n`;

  if (/<\/body>/i.test(html)) {
    return {
      html: html.replace(/<\/body>/i, `${gallery}</body>`),
      injected: missing,
    };
  }

  return { html: `${html}${gallery}`, injected: missing };
}

function imageSourceFromTag(tag: string): string {
  const quoted = tag.match(/\bsrc\s*=\s*(["'])(.*?)\1/i);
  if (quoted?.[2]) return quoted[2].trim();
  const unquoted = tag.match(/\bsrc\s*=\s*([^\s>]+)/i);
  return unquoted?.[1] ? unquoted[1].trim() : "";
}

/** Compara mídia por caminho (sem host) para reconhecer o mesmo ativo em
 *  formato relativo (`/api/storage/...`) ou absoluto (`https://app.../api/...`). */
function mediaKey(value: string): string {
  const raw = value.trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      return `${url.pathname}${url.search}`;
    } catch {
      return raw;
    }
  }
  return raw;
}

function isInternalMediaPath(pathname: string): boolean {
  return pathname.startsWith("/api/storage/")
    || pathname.startsWith("/api/sites/")
    || pathname.startsWith("/objects/");
}

/**
 * Remove imagens que o site não pode servir.
 *
 * O modelo às vezes inventa `<img src="https://images.unsplash.com/...">`
 * (ou placeholders/exemplos) quando o tenant não tem mídia real. Essas URLs
 * não existem, mas o HTML é salvo do mesmo jeito e o resultado são ícones de
 * imagem quebrada no preview e no site publicado.
 *
 * Regra conservadora: mantém Data URI, mídia interna do VendorAI, caminhos
 * relativos do próprio site e qualquer URL que esteja na lista de mídias
 * fornecidas pelo tenant. Só remove URL externa que ninguém forneceu.
 */
export function pruneUnverifiedImages(
  html: string,
  allowedMedia: readonly string[] | null | undefined,
): { html: string; removed: string[] } {
  const allowedKeys = new Set(
    normalizeRequiredImageUrls(allowedMedia)
      .flatMap((url) => [mediaKey(url), url.trim()])
      .filter(Boolean),
  );
  const removed: string[] = [];
  const result = html.replace(/<img\b[^>]*>/gi, (tag) => {
    const src = imageSourceFromTag(tag);
    if (!src) {
      // <img> só com srcset é válido; sem nenhuma fonte, viraria ícone quebrado.
      if (/\bsrcset\s*=/i.test(tag)) return tag;
      removed.push("(sem src)");
      return "";
    }
    if (/^(?:data|blob):/i.test(src)) return tag;
    if (/^\/(?!\/)/.test(src) || !/^[a-z][a-z0-9+.-]*:|^\/\//i.test(src)) {
      // Caminho relativo ao próprio documento/site — não é URL inventada.
      return tag;
    }
    if (!/^https?:\/\//i.test(src) && !/^\/\//i.test(src)) {
      removed.push(src);
      return "";
    }
    let pathname = "";
    try {
      const url = new URL(src.startsWith("//") ? `https:${src}` : src);
      pathname = `${url.pathname}${url.search}`;
    } catch {
      removed.push(src);
      return "";
    }
    if (isInternalMediaPath(pathname)) return tag;
    if (allowedKeys.has(pathname) || allowedKeys.has(src.trim())) return tag;
    removed.push(src);
    return "";
  });
  return { html: result, removed };
}
