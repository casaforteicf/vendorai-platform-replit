/**
 * Classificação de host no frontend.
 *
 * `app.appvendorai.com` e os hosts de homologação servem a aplicação; qualquer
 * outro subdomínio `<slug>.appvendorai.com` é site público de tenant. Antes,
 * `homolog(.2).appvendorai.com` caía na rota de site de tenant e mostrava
 * "Site não encontrado" — inclusive com auto-login de homologação existente no
 * Login —, o que impedia homologar a aplicação nesse ambiente.
 */

const PLATFORM_APP_HOSTS = new Set([
  "app.appvendorai.com",
  "homolog.appvendorai.com",
  "homolog2.appvendorai.com",
]);

export function isPlatformAppHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return PLATFORM_APP_HOSTS.has(host) || /^[a-z0-9-]+\.app\.appvendorai\.com$/.test(host);
}

/** Slug do site de tenant quando o host NÃO é a aplicação; `null` para a aplicação. */
export function tenantSlugFromHost(hostname: string): string | null {
  if (isPlatformAppHost(hostname)) return null;
  const match = hostname.trim().toLowerCase().match(/^([a-z0-9-]+)\.appvendorai\.com$/);
  return match?.[1] ?? null;
}
