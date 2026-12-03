/**
 * Regras de apresentação de "Negócios de parceiros" (lote REDE-DE-PARCEIROS — Fase 1).
 * Funções puras para poderem ser testadas sem DOM/rede.
 */

export type SlaState = "sem_prazo" | "atrasado" | "hoje" | "no_prazo";

export type SlaInfo = {
  state: SlaState;
  label: string;
  days: number;
};

const DAY_MS = 86_400_000;

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Traduz o prazo da etapa (stage_due_at) em rótulo e estado. */
export function slaStateOf(stageDueAt: string | null | undefined, now: Date = new Date()): SlaInfo {
  if (!stageDueAt) return { state: "sem_prazo", label: "Sem prazo definido", days: 0 };
  const due = new Date(stageDueAt).getTime();
  if (!Number.isFinite(due)) return { state: "sem_prazo", label: "Sem prazo definido", days: 0 };

  const diffDays = Math.round((startOfDay(new Date(due)) - startOfDay(now)) / DAY_MS);
  if (diffDays < 0) return { state: "atrasado", label: `Atrasado há ${Math.abs(diffDays)} d`, days: diffDays };
  if (diffDays === 0) return { state: "hoje", label: "Vence hoje", days: 0 };
  if (diffDays === 1) return { state: "no_prazo", label: "Vence amanhã", days: diffDays };
  return { state: "no_prazo", label: `Vence em ${diffDays} d`, days: diffDays };
}

export type StageDefinition = { key: string; label: string; ordem?: number };

export type RepresentationWorkRow<T> = T & {
  participation: {
    id: string;
    stage: string | null;
    pipeline?: string | null;
    stageDueAt?: string | null;
  };
};

export type StageGroup<T> = {
  key: string;
  label: string;
  ordem: number;
  rows: Array<RepresentationWorkRow<T>>;
};

/**
 * Agrupa as participações pelas etapas da pipeline da empresa que executa.
 * Etapas sem cards são omitidas; cards com etapa fora da configuração caem
 * num grupo "Sem etapa" para não desaparecerem da tela.
 */
export function groupByStage<T>(rows: Array<RepresentationWorkRow<T>>, stages: StageDefinition[]): Array<StageGroup<T>> {
  const ordered = [...stages].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
  const groups: Array<StageGroup<T>> = ordered.map((stage) => ({
    key: stage.key,
    label: stage.label,
    ordem: stage.ordem ?? 0,
    rows: rows.filter((row) => (row.participation.stage ?? "") === stage.key),
  }));
  const known = new Set(ordered.map((stage) => stage.key));
  const orphans = rows.filter((row) => !known.has(row.participation.stage ?? ""));
  if (orphans.length > 0) {
    groups.push({ key: "__sem_etapa", label: "Sem etapa", ordem: Number.MAX_SAFE_INTEGER, rows: orphans });
  }
  return groups.filter((group) => group.rows.length > 0 || group.key === "__sem_etapa");
}

export function countOverdue<T>(rows: Array<RepresentationWorkRow<T>>, now: Date = new Date()): number {
  return rows.filter((row) => slaStateOf(row.participation.stageDueAt, now).state === "atrasado").length;
}
