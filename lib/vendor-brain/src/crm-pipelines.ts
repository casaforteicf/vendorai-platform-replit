/**
 * Catálogo estável das pipelines do CRM.
 *
 * A `key` é o identificador permanente usado por negócios, etapas, filtros,
 * relatórios e automações. O nome (`label`) é só o rótulo editável por tenant.
 * Cada pipeline do catálogo é sustentada por um módulo real do produto — por
 * isso criar uma pipeline significa habilitar um módulo ainda não provisionado
 * no tenant, e não inventar um quadro sem dados por trás.
 */
export const CRM_PIPELINE_CATALOG = [
  { key: "comercial", label: "Comercial", href: "/deals" },
  { key: "execucao", label: "Execução / Pedidos", href: "/pipeline-operacional/execucao" },
  { key: "suporte", label: "Suporte / Assistência", href: "/pipeline-operacional/suporte" },
  { key: "aquecimento", label: "Aquecimento", href: "/pipeline-relacionamento/aquecimento" },
  { key: "parceiros", label: "Parceiros", href: "/pipeline-relacionamento/parceiros" },
  { key: "scout", label: "Scout", href: "/scout/pipeline" },
] as const;

export type CrmPipelineKey = (typeof CRM_PIPELINE_CATALOG)[number]["key"];

export const CRM_PIPELINE_KEYS: readonly CrmPipelineKey[] = CRM_PIPELINE_CATALOG.map((entry) => entry.key);

export function isCrmPipelineKey(value: unknown): value is CrmPipelineKey {
  return typeof value === "string" && (CRM_PIPELINE_KEYS as readonly string[]).includes(value);
}

export function crmPipelineCatalogEntry(key: string): (typeof CRM_PIPELINE_CATALOG)[number] | null {
  return CRM_PIPELINE_CATALOG.find((entry) => entry.key === key) ?? null;
}

export function crmPipelineDefaultLabel(key: string): string {
  return crmPipelineCatalogEntry(key)?.label ?? key;
}

export function crmPipelineHref(key: string): string {
  return crmPipelineCatalogEntry(key)?.href ?? "/deals";
}

/**
 * Ponto de entrada visual: a pipeline comercial é o padrão do CRM e as demais
 * mantêm a ordem atual das abas.
 */
/**
 * Etapa de entrada (default) de cada pipeline. Novos negócios/cards nascem
 * nesta etapa; retirá-la deixaria registros numa etapa inexistente.
 */
export const CRM_PIPELINE_ENTRY_STAGE: Record<CrmPipelineKey, string> = {
  comercial: "novo",
  execucao: "pedido_confirmado",
  suporte: "chamado_cliente",
  aquecimento: "aquecimento_lead",
  parceiros: "parceiro_identificado",
  scout: "identificada",
};

/**
 * Etapas terminais/semânticas que não podem ser retiradas: ganho/perdido e
 * entrega sustentam cálculos, relatórios e automações; o mesmo vale para o
 * encerramento dos fluxos operacionais, de relacionamento e do Scout.
 */
export const CRM_PIPELINE_TERMINAL_STAGES: Record<CrmPipelineKey, readonly string[]> = {
  comercial: ["ganho", "perdido", "entregue"],
  execucao: ["concluido", "cancelado"],
  suporte: ["concluido", "fechamento_assistencia", "cancelado"],
  aquecimento: ["aquecimento_retomado", "inativo"],
  parceiros: ["parceiro_ativo", "inativo"],
  scout: ["convertida", "descartada"],
};

export function crmPipelineTerminalStages(pipeline: CrmPipelineKey): ReadonlySet<string> {
  return new Set(CRM_PIPELINE_TERMINAL_STAGES[pipeline] ?? []);
}

/** Entrada e terminais são protegidas: retirá-las quebra criação/cálculo. */
export function isProtectedCrmStage(pipeline: CrmPipelineKey, stageKey: string): boolean {
  return CRM_PIPELINE_ENTRY_STAGE[pipeline] === stageKey
    || crmPipelineTerminalStages(pipeline).has(stageKey);
}

export function crmPipelineCatalogOrder(keys: readonly string[]): string[] {
  const rank = new Map(CRM_PIPELINE_KEYS.map((key, index) => [key, index]));
  return [...keys].sort((a, b) => (rank.get(a as CrmPipelineKey) ?? 999) - (rank.get(b as CrmPipelineKey) ?? 999));
}
