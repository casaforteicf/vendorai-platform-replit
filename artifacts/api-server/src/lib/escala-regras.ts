/**
 * Regras de folga da escala A&B.
 *
 * Espelho da validação do frontend (artifacts/frontend/src/lib/escala-ab.ts,
 * `problemasEscala`). Mantenha as duas em sincronia:
 *  - mínimo de 2 folgas por semana completa;
 *  - última semana parcial proporcional (round(dias × 2/7));
 *  - pelo menos 1 domingo de folga no mês;
 *  - nenhum dia sem ninguém trabalhando;
 *  - 12x36 fica fora dessas regras.
 */
export type EscalaRegrasState = {
  start?: unknown;
  staff?: unknown;
};

type StaffLike = { name?: unknown; regime?: unknown; schedule?: unknown };

function diasNoMes(start: string): number {
  const d = new Date(`${start}T12:00:00`);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

function diaSemana(start: string, offset: number): number {
  return new Date(new Date(`${start}T12:00:00`).getTime() + offset * 86400000).getDay();
}

export function problemasEscala(state: EscalaRegrasState): string[] {
  const start = typeof state.start === "string" && /^\d{4}-\d{2}-\d{2}$/.test(state.start) ? state.start : null;
  const staff = Array.isArray(state.staff) ? (state.staff as StaffLike[]) : [];
  if (!start || staff.length === 0) return [];

  const total = diasNoMes(start);
  const semanas = Math.floor(total / 7);
  const resto = total % 7;
  const domingos = Array.from({ length: total }, (_, d) => d).filter((d) => diaSemana(start, d) === 0);
  const out: string[] = [];
  const escalas = staff.map((s) => {
    const schedule = Array.isArray(s.schedule) ? s.schedule.map((v) => (v === "T" ? "T" : "F")) : [];
    return { nome: String(s.name ?? "") || "Sem nome", regime: String(s.regime ?? ""), schedule };
  });

  for (const s of escalas) {
    if (s.regime === "12x36") continue;
    if (s.schedule.length < total) {
      out.push(`${s.nome}: escala incompleta (${s.schedule.length}/${total} dias)`);
      continue;
    }
    for (let w = 0; w < semanas; w += 1) {
      const folgas = 7 - s.schedule.slice(w * 7, w * 7 + 7).filter((v) => v === "T").length;
      if (folgas < 2) out.push(`${s.nome}: semana ${w + 1} com ${folgas} folga(s) (mínimo 2)`);
    }
    if (resto > 0) {
      const porSemana = s.regime === "5x2 parcial" ? 3 : 2;
      const minimo = Math.round((resto * porSemana) / 7);
      const inicio = semanas * 7;
      const folgas = resto - s.schedule.slice(inicio, inicio + resto).filter((v) => v === "T").length;
      if (folgas < minimo) out.push(`${s.nome}: últimos ${resto} dias com ${folgas} folga(s) (mínimo ${minimo})`);
    }
    if (domingos.length > 0 && !domingos.some((d) => s.schedule[d] !== "T")) {
      out.push(`${s.nome}: sem domingo de folga no mês`);
    }
  }

  for (let d = 0; d < total; d += 1) {
    if (!escalas.some((s) => s.schedule[d] === "T")) {
      const dia = String(d + 1).padStart(2, "0");
      const mes = start.slice(5, 7);
      out.push(`${dia}/${mes}: todos os colaboradores de folga`);
    }
  }

  return out;
}
