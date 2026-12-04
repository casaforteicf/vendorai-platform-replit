/**
 * P1 — auditoria Arqdor 03/12/2026 (ARQ-007).
 * O runtime de produção registrou "Failed to parse URL from /api/storage/...":
 * `fetch` relativo falha no Node. Todo acesso server-side a mídia passa por
 * esta normalização antes de sair para a rede.
 */
export function toAbsoluteMediaUrl(
  raw: string | null | undefined,
  baseUrl: string = `http://127.0.0.1:${process.env["PORT"] ?? 8080}`,
): string {
  const value = (raw ?? "").trim();
  if (!value) return value;
  if (/^(https?:|data:|blob:)/i.test(value)) return value;
  if (value.startsWith("//")) return `http:${value}`;
  if (value.startsWith("/")) return `${baseUrl}${value}`;
  return `${baseUrl}/${value.replace(/^\/+/, "")}`;
}

export function isInternalStoragePath(raw: string | null | undefined): boolean {
  const value = (raw ?? "").trim();
  return value.startsWith("/objects/") || value.startsWith("/api/storage/objects/");
}
