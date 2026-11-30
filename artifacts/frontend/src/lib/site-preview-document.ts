/**
 * Preview do Site Generator em nova aba.
 *
 * O botão "Abrir em nova aba" monta o HTML salvo em um Blob e abre com
 * `URL.createObjectURL`. Uma URL `blob:` é "cannot-be-a-base": o parser de URL
 * rejeita qualquer referência relativa resolvida contra ela
 * (`new URL('/api/x', 'blob:https://app.../uuid')` lança erro). Consequência
 * prática no preview:
 *
 * - `<img src="/api/storage/objects/...">` (mídia real do tenant) não carrega;
 * - o painel "Site Generator 2.0" não consegue chamar `/api/.../qa` e cai em
 *   "Não foi possível analisar".
 *
 * Injetar `<base href="origem/">` no documento do Blob devolve uma base
 * navegável — o Blob herda a origem do VendorAI, então mídia e API voltam a ser
 * same-origin. A função é idempotente: se o HTML já declara `<base>`, ele é
 * preservado como está.
 *
 * Além disso, quando o preview roda em HTTPS, URL absoluta `http://` do próprio
 * VendorAI é promovida para `https://` (conteúdo misto é bloqueado pelo
 * navegador e aparece exatamente como imagem quebrada). A promoção só toca o
 * host do preview — nunca um host de terceiro.
 */

export function resolvePreviewOrigin(rawOrigin: string | null | undefined): string {
  try {
    const url = new URL(String(rawOrigin ?? ""));
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    return url.origin;
  } catch {
    return "";
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function upgradeSameHostInsecureUrls(html: string, origin: string | null | undefined): string {
  const safeOrigin = resolvePreviewOrigin(origin);
  if (!html || !safeOrigin.startsWith("https://")) return html;
  const host = safeOrigin.slice("https://".length);
  const pattern = new RegExp(`http://${escapeRegExp(host)}(?=[/"'\\s)<>])`, "gi");
  return html.replace(pattern, `https://${host}`);
}

export function withPreviewBaseUrl(html: string, origin: string | null | undefined): string {
  if (!html) return html;
  const safeOrigin = resolvePreviewOrigin(origin);
  if (!safeOrigin) return html;

  const upgraded = upgradeSameHostInsecureUrls(html, safeOrigin);
  if (/<base\b/i.test(upgraded)) return upgraded;

  const baseTag = `<base href="${safeOrigin}/">`;
  const headOpen = /<head\b[^>]*>/i.exec(upgraded);
  if (headOpen) return upgraded.replace(headOpen[0], `${headOpen[0]}${baseTag}`);

  const htmlOpen = /<html\b[^>]*>/i.exec(upgraded);
  if (htmlOpen) return upgraded.replace(htmlOpen[0], `${htmlOpen[0]}<head>${baseTag}</head>`);

  return `${baseTag}${upgraded}`;
}
