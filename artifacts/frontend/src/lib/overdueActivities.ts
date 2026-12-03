/**
 * Classificação de atraso das atividades abertas.
 *
 * A fila usa o vencimento persistido (`data_vencimento`) e o instante atual;
 * não reinterpreta status concluído/cancelado — o endpoint já devolve apenas
 * atividades `pendente` vencidas. Assim o indicador não conta item encerrado
 * como atraso.
 */

export type OverdueActivityLike = {
  id: string;
  dataVencimento?: string | null;
  responsavelId?: string | null;
  status?: string | null;
};

export type OverdueBucket = "ate30" | "31a90" | "acima90";

export type OverdueSummary = {
  total: number;
  semResponsavel: number;
  ate30: number;
  de31a90: number;
  acima90: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Dias inteiros de atraso; 0 se o vencimento ainda não passou ou é inválido. */
export function overdueDays(dueDate: string | null | undefined, now: number = Date.now()): number {
  if (!dueDate) return 0;
  const due = new Date(dueDate).getTime();
  if (!Number.isFinite(due) || due >= now) return 0;
  return Math.floor((now - due) / DAY_MS);
}

export function overdueBucket(days: number): OverdueBucket {
  if (days > 90) return "acima90";
  if (days >= 31) return "31a90";
  return "ate30";
}

export function summarizeOverdue(
  activities: OverdueActivityLike[],
  now: number = Date.now(),
): OverdueSummary {
  const summary: OverdueSummary = { total: 0, semResponsavel: 0, ate30: 0, de31a90: 0, acima90: 0 };

  for (const activity of activities) {
    if (activity.status && activity.status !== "pendente") continue;
    const days = overdueDays(activity.dataVencimento, now);
    if (days <= 0) continue;

    summary.total += 1;
    if (!activity.responsavelId) summary.semResponsavel += 1;

    const bucket = overdueBucket(days);
    if (bucket === "acima90") summary.acima90 += 1;
    else if (bucket === "31a90") summary.de31a90 += 1;
    else summary.ate30 += 1;
  }

  return summary;
}
