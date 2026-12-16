import { useEffect, useId, useMemo, useState } from "react";
import {
  ROTULOS_APROVACAO,
  contar,
  custoExtras,
  diaSemana,
  diasNoMes,
  normalizarEstado,
  rotuloDia,
  type EscalaState,
} from "@/lib/escala-ab";

export type EscalaVersaoHistorico = {
  id: string;
  version: number;
  createdAt: string;
  colaboradores?: number;
  inicio?: string | null;
};

type Props = {
  base: string;
  headers: Record<string, string>;
  versao: EscalaVersaoHistorico;
  onClose: () => void;
};

function inicioMesAtual(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

function rotuloPeriodo(inicio: string): string {
  return new Date(`${inicio}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}

/**
 * Visualização somente leitura de uma versão do histórico da escala.
 * Não altera a edição atual nem chama as rotas de restauração.
 */
export default function EscalaVersaoPreview({ base, headers, versao, onClose }: Props) {
  const tituloId = useId();
  const [estado, setEstado] = useState<EscalaState | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [semana, setSemana] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setCarregando(true);
    setErro(null);
    setEstado(null);
    setSemana(0);

    async function carregar() {
      try {
        const resposta = await fetch(`${base}/historico/${encodeURIComponent(versao.id)}`, {
          headers,
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await resposta.json().catch(() => null);
        if (!resposta.ok) throw new Error(body?.error ?? "Não foi possível carregar a versão.");
        if (!body?.versao?.state) throw new Error("Esta versão não contém uma escala para visualizar.");
        if (controller.signal.aborted) return;
        setEstado(normalizarEstado(body.versao.state, versao.inicio ?? inicioMesAtual()));
      } catch (falha) {
        if (controller.signal.aborted) return;
        setErro(falha instanceof Error ? falha.message : String(falha));
      } finally {
        if (!controller.signal.aborted) setCarregando(false);
      }
    }

    void carregar();
    return () => controller.abort();
  }, [base, headers, versao.id, versao.inicio]);

  useEffect(() => {
    function fechar(evento: KeyboardEvent) {
      if (evento.key === "Escape") onClose();
    }
    window.addEventListener("keydown", fechar);
    return () => window.removeEventListener("keydown", fechar);
  }, [onClose]);

  const totalDias = estado ? diasNoMes(estado.start) : 0;
  const semanas = estado ? Math.ceil(totalDias / 7) : 0;
  const semanaEfetiva = semanas > 0 ? Math.min(semana, semanas - 1) : 0;
  const semanaAtual = semanaEfetiva * 7;
  const diasVisiveis = estado ? estado.days.slice(semanaAtual, Math.min(semanaAtual + 7, totalDias)) : [];
  const contagem = useMemo(() => (estado ? contar(estado).slice(0, totalDias) : []), [estado, totalDias]);
  const estadoMes = useMemo(() => (estado
    ? { ...estado, days: estado.days.slice(0, totalDias), staff: estado.staff.map((s) => ({ ...s, schedule: s.schedule.slice(0, totalDias) })) }
    : null), [estado, totalDias]);
  const totalExtras = contagem.reduce((a, b) => a + b.totalExtras, 0);
  const custo = estadoMes ? custoExtras(estadoMes) : 0;
  const status = estado?.approval?.status ?? "rascunho";
  const classeStatus = status === "publicado" ? "esc-badge esc-badge--published" : status === "aprovado" ? "esc-badge esc-badge--approved" : "esc-badge esc-badge--draft";
  const colaboradores = estado?.staff.length ?? versao.colaboradores;
  const periodo = estado?.start ? rotuloPeriodo(estado.start) : versao.inicio ? rotuloPeriodo(versao.inicio) : "Período não informado";

  return (
    <div className="esc-scrim" role="dialog" aria-modal="true" aria-labelledby={tituloId} onClick={onClose}>
      <div className="esc-modal flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden" onClick={(evento) => evento.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b p-5" style={{ borderColor: "var(--esc-line)" }}>
          <div>
            <p className="esc-eyebrow">Histórico da escala</p>
            <h2 id={tituloId} className="esc-title mt-1 text-xl font-semibold">Versão v{versao.version}</h2>
            <p className="esc-muted mt-1 text-sm">
              {periodo}
              {colaboradores != null ? ` · ${colaboradores} colaborador${colaboradores === 1 ? "" : "es"}` : ""}
              {` · ${new Date(versao.createdAt).toLocaleString("pt-BR")}`}
            </p>
          </div>
          <button type="button" className="esc-btn" onClick={onClose} autoFocus>Fechar</button>
        </div>

        <div className="overflow-auto p-5">
          <p className="esc-muted text-sm">Somente leitura. A escala atual não foi alterada.</p>
          {carregando && <p role="status" className="esc-muted mt-3 text-sm">Carregando versão…</p>}
          {erro && <p role="alert" className="esc-alert esc-alert--error mt-3">{erro}</p>}

          {estado && (
            <>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="esc-kpi-label">Status</span>
                <span className={classeStatus}>{ROTULOS_APROVACAO[status]}</span>
                {estado.approval?.at && <span className="esc-muted text-xs">· {new Date(estado.approval.at).toLocaleString("pt-BR")}</span>}
                {estado.approval?.note && <span className="esc-muted text-xs">· {estado.approval.note}</span>}
              </div>

              <section className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {[
                  ["Colaboradores", estado.staff.length],
                  ["Extras no mês", totalExtras],
                  ["Pico de extras/dia", Math.max(0, ...contagem.map((c) => c.totalExtras))],
                  ["Custo previsto extras", custo.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })],
                  ["Menor equipe fixa", Math.min(...contagem.map((c) => c.total))],
                ].map(([label, valor]) => (
                  <div key={String(label)} className="esc-card-flat p-4">
                    <p className="esc-kpi-label">{label}</p>
                    <p className="esc-kpi-value mt-1">{valor}</p>
                  </div>
                ))}
              </section>

              <section className="esc-card-flat mt-4 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="esc-section-title">Escala nominal</h3>
                    <p className="esc-section-hint mt-1">T = trabalha · F = folga · FT = falta · — = não aplicável.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="esc-kpi-label">Semana</span>
                    {Array.from({ length: semanas }, (_, s) => (
                      <button
                        key={s}
                        type="button"
                        aria-pressed={semanaEfetiva === s}
                        onClick={() => setSemana(s)}
                        className="esc-week"
                      >
                        {s + 1}
                        <span className="esc-week-range ml-1">{rotuloDia(estado, s * 7)}–{rotuloDia(estado, Math.min(s * 7 + 6, totalDias - 1))}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="esc-card-flat mt-3 max-h-[55vh] overflow-auto">
                  <table className="esc-table min-w-[1080px]">
                    <thead>
                      <tr>
                        <th className="esc-th esc-th--name min-w-[230px]">Colaborador</th>
                        <th className="esc-th min-w-[120px]">Setor / turno</th>
                        <th className="esc-th min-w-[130px]">Regime</th>
                        {diasVisiveis.map((_, d) => {
                          const dia = semanaAtual + d;
                          return (
                            <th key={dia} className="esc-th min-w-[64px]">
                              <span>{rotuloDia(estado, dia)}</span>
                              <span className="esc-th-sub">{diaSemana(estado, dia)}</span>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {estado.staff.map((s, i) => (
                        <tr key={i} className="esc-row">
                          <td className="esc-td esc-td--name">
                            <span className="font-medium">{s.name || "Sem nome"}</span>
                            <div className="esc-name-role">{s.role}</div>
                          </td>
                          <td className="esc-td">{s.sector} {s.shift}</td>
                          <td className="esc-td text-xs">{s.regime}</td>
                          {diasVisiveis.map((_, d) => {
                            const dia = semanaAtual + d;
                            const v = s.schedule[dia];
                            return (
                              <td key={dia} className="esc-td">
                                <span
                                  title={`${s.name} · ${rotuloDia(estado, dia)}: ${v === "T" ? "trabalha" : v === "F" ? "folga" : v === "FT" ? "falta" : "não aplicável"}`}
                                  className={`esc-chip ${v === "T" ? "esc-chip--work" : "esc-chip--off"}${v === "—" ? " esc-chip--locked" : ""}`}
                                >
                                  {v}
                                </span>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                      {estado.staff.length === 0 && (
                        <tr><td colSpan={3 + diasVisiveis.length} className="esc-td p-6">Nenhum colaborador nesta versão.</td></tr>
                      )}
                    </tbody>
                    <tfoot>
                      {[
                        ["Efetivos", contagem.slice(semanaAtual, semanaAtual + diasVisiveis.length).map((c) => c.total)],
                        ["Extras", contagem.slice(semanaAtual, semanaAtual + diasVisiveis.length).map((c) => c.totalExtras)],
                      ].map(([label, valores]) => (
                        <tr key={String(label)}>
                          <th colSpan={3} className="esc-foot__label">{label}</th>
                          {(valores as number[]).map((v, d) => <td key={d} className="esc-foot__value">{v}</td>)}
                        </tr>
                      ))}
                    </tfoot>
                  </table>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
