/**
 * Regras de folga da escala A&B.
 *
 * Espelho da validação do frontend (artifacts/frontend/src/lib/escala-ab.ts,
 * `problemasEscala`). Mantenha as duas em sincronia:
 *  - mínimo de 2 folgas por semana completa;
 *  - somente domingos a sábados inteiros dentro do mês;
 *  - pelo menos 1 domingo de folga no mês;
 *  - nenhum dia sem ninguém trabalhando;
 *  - 12x36 fica fora dessas regras.
 */
export type EscalaRegrasState = {
  start?: unknown;
  staff?: unknown;
  offPairs?: string[][];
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
  const deslocamento = diaSemana(start,0);
  const domingos = Array.from({ length: total }, (_, d) => d).filter((d) => diaSemana(start, d) === 0);
  const out: string[] = [];
  const escalas = staff.map((s) => {
    const schedule = Array.isArray(s.schedule) ? s.schedule.map((v) => (v === "FT" ? "FT" : v === "—" ? "—" : v === "T" ? "T" : "F")) : [];
    return { nome: String(s.name ?? "") || "Sem nome", regime: String(s.regime ?? ""), schedule };
  });

  const hojeFolgas = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const primeiroDia = Math.max(0, Math.round((Date.parse(hojeFolgas) - Date.parse(start)) / 86400000));
  for (const [a,b] of state.offPairs ?? []) {
    const first = escalas.filter(s => s.nome === a);
    const second = escalas.filter(s => s.nome === b);
    if (!a?.trim() || !b?.trim() || a === b || first.length !== 1 || second.length !== 1) {
      out.push("Revise o par de folgas (nome ausente ou repetido): " + a + " / " + b);
      continue;
    }
    const dates = Array.from({length:total},(_,d)=>d)
      .filter(d => d >= primeiroDia && first[0]!.schedule[d] === "F" && second[0]!.schedule[d] === "F");
    if (dates.length) out.push(a + " e " + b + " • folgas simultâneas nos dias " + dates.map(d=>d+1).join(", "));
  }
  for (const s of escalas) {
    if (s.regime === "12x36") continue;
    if (s.schedule.length < total) {
      out.push(`${s.nome}: escala incompleta (${s.schedule.length}/${total} dias)`);
      continue;
    }
    for (let inicio=(7-deslocamento)%7; inicio+7<=total; inicio+=7) {
      const w=(inicio+deslocamento)/7;
      const semana = s.schedule.slice(inicio,inicio+7);
      if (semana.every(v => v === "—")) continue;
      const folgas = semana.filter(v => v === "F").length;
      if (folgas < 2) out.push(`${s.nome}: semana ${w + 1} com ${folgas} folga(s) (mínimo 2)`);
    }
    if (domingos.some(d=>s.schedule[d]!=="—") && !domingos.some((d) => s.schedule[d] === "F")) {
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
