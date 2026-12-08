/**
 * Monta as abas do CRM a partir da configuração do tenant.
 *
 * Regras (testadas em `pipeline-tabs.test.ts`):
 * - pipeline arquivada não aparece;
 * - a ordem e o rótulo vêm do tenant;
 * - módulos do catálogo ainda não provisionados continuam visíveis com o
 *   rótulo padrão (não perdemos abas que existiam antes da gestão por tenant);
 * - a aba da página atual nunca desaparece.
 */
export type PipelineTabRow = {
  key: string;
  label: string;
  ordem: number;
  archivedAt: string | null;
};

export type PipelineCatalogTab = { key: string; label: string; href: string };

export function buildPipelineTabs(
  rows: PipelineTabRow[],
  catalog: PipelineCatalogTab[],
  activeKey?: string,
): PipelineCatalogTab[] {
  const hrefByKey = new Map(catalog.map((entry) => [entry.key, entry.href]));
  const rowsByKey = new Map(rows.map((row) => [row.key, row]));

  const configured = rows
    .filter((row) => !row.archivedAt)
    .sort((a, b) => a.ordem - b.ordem)
    .map((row) => ({
      key: row.key,
      label: row.label,
      href: hrefByKey.get(row.key) ?? catalog.find((entry) => entry.key === row.key)?.href ?? "/deals",
    }));

  const missing = catalog
    .filter((entry) => !rowsByKey.has(entry.key))
    .map((entry) => ({ ...entry }));

  const tabs = [...configured, ...missing];
  // A aba ativa só é readicionada quando o tenant ainda não tem linha para ela
  // (configuração em carregamento). Pipeline arquivada permanece oculta.
  if (activeKey && !tabs.some((tab) => tab.key === activeKey) && !rowsByKey.has(activeKey)) {
    const fallback = catalog.find((entry) => entry.key === activeKey);
    if (fallback) tabs.push(fallback);
  }
  return tabs;
}
