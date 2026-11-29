import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useWorkspaceProject } from "../WorkspaceContext";

type Etapa = {
  id: string;
  nome: string;
  descricao?: string | null;
  ordem: number;
  dataInicioPrevista?: string | null;
  dataFimPrevista?: string | null;
  dataInicioReal?: string | null;
  dataFimReal?: string | null;
  status: string;
  percentualExecutado: number;
  responsavel?: string | null;
  equipeNome?: string | null;
  equipeQuantidade: number;
  horasDia: number;
  custoHoraPessoa: number;
  produtividadeDia: number;
  custoPrevisto: number;
  pesoFisico: number;
  marco: boolean;
};

type Dependencia = {
  id: string;
  etapaId: string;
  dependeDeEtapaId: string;
  tipo: "FS" | "SS" | "FF" | "SF";
  defasagemDias: number;
};

type Compra = {
  valorTotal: number;
  status?: string | null;
  descricao?: string | null;
  fornecedor?: string | null;
  etapaNome?: string | null;
  dataNecessidade?: string | null;
  dataLimiteCompra?: string | null;
  prazoFornecedorDias: number;
  riscoCronograma?: "ok" | "atencao" | "atrasado" | "sem_data" | string | null;
};

type CpmStage = {
  etapaId: string;
  nome: string;
  durationDays: number;
  earlyStart: string;
  earlyFinish: string;
  lateStart: string;
  lateFinish: string;
  totalFloatDays: number;
  freeFloatDays: number;
  critical: boolean;
};

type CpmBundle = {
  valid: boolean;
  error?: string;
  projectStart: string | null;
  projectFinish: string | null;
  projectDurationDays: number;
  criticalIds: string[];
  stages: CpmStage[];
};

type Bundle = {
  obra: { id: string; nome: string; orcamentoTotal: number; custoRealizado: number };
  etapas: Etapa[];
  dependencias: Dependencia[];
  compras: Compra[];
  cpm: CpmBundle | null;
};

type Props = { arqState?: any };

type WorkCalendar = {
  segunda: boolean;
  terca: boolean;
  quarta: boolean;
  quinta: boolean;
  sexta: boolean;
  sabado: boolean;
  domingo: boolean;
  horasDia: number;
  feriados: string[];
};

type BaselineEtapa = {
  etapa_id?: string;
  etapaId?: string;
  nome: string;
  data_inicio_prevista?: string | null;
  data_fim_prevista?: string | null;
  custo_previsto?: string | number | null;
  peso_fisico?: string | number | null;
  equipe_nome?: string | null;
  equipe_quantidade?: number | null;
  horas_dia?: string | number | null;
};

type BaselineBundle = {
  baseline: { id: string; nome: string; created_at?: string; createdAt?: string } | null;
  etapas: BaselineEtapa[];
};

type EtapaDraft = {
  nome: string;
  dataInicioPrevista: string;
  dataFimPrevista: string;
  responsavel: string;
  equipeNome: string;
  equipeQuantidade: string;
  horasDia: string;
  custoHoraPessoa: string;
  produtividadeDia: string;
  custoPrevisto: string;
  pesoFisico: string;
  marco: boolean;
};

type NewEtapaDraft = EtapaDraft & { predecessorId: string; tipo: "FS" | "SS" | "FF" | "SF"; defasagemDias: string };

const EMPTY_NEW: NewEtapaDraft = {
  nome: "",
  dataInicioPrevista: "",
  dataFimPrevista: "",
  responsavel: "",
  equipeNome: "",
  equipeQuantidade: "1",
  horasDia: "8",
  custoHoraPessoa: "0",
  produtividadeDia: "0",
  custoPrevisto: "0",
  pesoFisico: "0",
  marco: false,
  predecessorId: "",
  tipo: "FS",
  defasagemDias: "0",
};

function token() {
  return localStorage.getItem("vendorai_token") ?? "";
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as any)?.error ?? `Erro ${response.status}`);
  return data as T;
}

function projectMeta(arqState: any, projectCtx: any) {
  const candidate = arqState?.currentProject ?? arqState?.selectedProject ?? arqState?.project ?? {};
  return {
    id: String(projectCtx?.id || arqState?.projectId || candidate?.id || ""),
    name: String(projectCtx?.name || candidate?.titulo || candidate?.title || candidate?.name || "Projeto ARQDOR"),
    clientName: candidate?.clienteNome || candidate?.clientName || null,
    budget: candidate?.orcamentoTotal || null,
    status: candidate?.status || null,
  };
}

function normalizeEtapa(raw: any): Etapa {
  return {
    id: String(raw?.id ?? ""),
    nome: String(raw?.nome ?? "Etapa"),
    descricao: raw?.descricao ?? null,
    ordem: Number(raw?.ordem ?? 0),
    dataInicioPrevista: raw?.dataInicioPrevista ?? raw?.data_inicio_prevista ?? null,
    dataFimPrevista: raw?.dataFimPrevista ?? raw?.data_fim_prevista ?? null,
    dataInicioReal: raw?.dataInicioReal ?? raw?.data_inicio_real ?? null,
    dataFimReal: raw?.dataFimReal ?? raw?.data_fim_real ?? null,
    status: String(raw?.status ?? "pendente"),
    percentualExecutado: Number(raw?.percentualExecutado ?? raw?.percentual_executado ?? 0),
    responsavel: raw?.responsavel ?? null,
    equipeNome: raw?.equipeNome ?? raw?.equipe_nome ?? null,
    equipeQuantidade: Number(raw?.equipeQuantidade ?? raw?.equipe_quantidade ?? 1),
    horasDia: Number(raw?.horasDia ?? raw?.horas_dia ?? 8),
    custoHoraPessoa: Number(raw?.custoHoraPessoa ?? raw?.custo_hora_pessoa ?? 0),
    produtividadeDia: Number(raw?.produtividadeDia ?? raw?.produtividade_dia ?? 0),
    custoPrevisto: Number(raw?.custoPrevisto ?? raw?.custo_previsto ?? 0),
    pesoFisico: Number(raw?.pesoFisico ?? raw?.peso_fisico ?? 0),
    marco: Boolean(raw?.marco),
  };
}

function normalizeDependencia(raw: any): Dependencia {
  const tipo = String(raw?.tipo ?? "FS") as Dependencia["tipo"];
  return {
    id: String(raw?.id ?? ""),
    etapaId: String(raw?.etapaId ?? raw?.etapa_id ?? ""),
    dependeDeEtapaId: String(raw?.dependeDeEtapaId ?? raw?.depende_de_etapa_id ?? ""),
    tipo: ["FS", "SS", "FF", "SF"].includes(tipo) ? tipo : "FS",
    defasagemDias: Number(raw?.defasagemDias ?? raw?.defasagem_dias ?? 0),
  };
}

function money(value: number) {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
}

function dateValue(value?: string | null) {
  if (!value) return null;
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function diffDays(a: Date, b: Date) {
  return Math.round((a.getTime() - b.getTime()) / 86_400_000);
}

function addCalendarDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function isoDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function durationDays(etapa: Etapa) {
  const start = dateValue(etapa.dataInicioPrevista);
  const end = dateValue(etapa.dataFimPrevista);
  if (!start || !end) return etapa.marco ? 0 : 1;
  return Math.max(0, diffDays(end, start)) + (etapa.marco ? 0 : 1);
}

function plannedPercent(etapa: Etapa, now = new Date()) {
  const start = dateValue(etapa.dataInicioPrevista);
  const end = dateValue(etapa.dataFimPrevista);
  if (!start || !end) return 0;
  if (etapa.marco) return now >= end ? 100 : 0;
  if (now <= start) return 0;
  if (now >= end) return 100;
  const total = Math.max(1, end.getTime() - start.getTime());
  return Math.max(0, Math.min(100, ((now.getTime() - start.getTime()) / total) * 100));
}

function statusLabel(status: string) {
  if (status === "concluida") return "Concluída";
  if (status === "em_andamento") return "Em andamento";
  return "Pendente";
}

function dependencyLabel(tipo: Dependencia["tipo"]) {
  return ({ FS: "Término → Início", SS: "Início → Início", FF: "Término → Término", SF: "Início → Término" } as const)[tipo];
}

function draftFrom(etapa: Etapa): EtapaDraft {
  return {
    nome: etapa.nome,
    dataInicioPrevista: etapa.dataInicioPrevista ?? "",
    dataFimPrevista: etapa.dataFimPrevista ?? "",
    responsavel: etapa.responsavel ?? "",
    equipeNome: etapa.equipeNome ?? "",
    equipeQuantidade: String(etapa.equipeQuantidade || 1),
    horasDia: String(etapa.horasDia || 8),
    custoHoraPessoa: String(etapa.custoHoraPessoa || 0),
    produtividadeDia: String(etapa.produtividadeDia || 0),
    custoPrevisto: String(etapa.custoPrevisto || 0),
    pesoFisico: String(etapa.pesoFisico || 0),
    marco: etapa.marco,
  };
}

function Metric({ label, value, hint, danger }: { label: string; value: string; hint?: string; danger?: boolean }) {
  return (
    <div className="rounded-3xl border border-border bg-card p-4 shadow-sm">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
      <p className={`mt-2 text-2xl font-semibold ${danger ? "text-rose-600" : "text-foreground"}`}>{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function DraggableScheduleGantt({
  etapas,
  timeline,
  criticalIds,
  onUpdateDates,
}: {
  etapas: Etapa[];
  timeline: { start: Date; end: Date; span: number };
  criticalIds: Set<string>;
  onUpdateDates: (etapaId: string, start: string, end: string) => Promise<void>;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [, forceUpdate] = useState(0);
  const [savingId, setSavingId] = useState<string | null>(null);
  const dragRef = useRef<{
    etapaId: string;
    mode: "move" | "left" | "right";
    startX: number;
    origOffset: number;
    origDuration: number;
    prevOffset: number;
    prevDuration: number;
  } | null>(null);

  const LABEL_W = 176;
  const ROW_H = 46;
  const totalDays = Math.max(1, diffDays(timeline.end, timeline.start) + 1);
  const scheduled = etapas.filter((item) => dateValue(item.dataInicioPrevista) && dateValue(item.dataFimPrevista));
  const todayOffset = diffDays(new Date(), timeline.start);
  const tickStep = Math.max(1, Math.ceil(totalDays / 8));
  const ticks: number[] = [];
  for (let day = 0; day < totalDays; day += tickStep) ticks.push(day);
  if (ticks[ticks.length - 1] !== totalDays - 1) ticks.push(totalDays - 1);

  function startDrag(e: React.MouseEvent, etapa: Etapa, mode: "move" | "left" | "right") {
    const start = dateValue(etapa.dataInicioPrevista);
    const end = dateValue(etapa.dataFimPrevista);
    if (!start || !end || etapa.marco) return;
    e.preventDefault();
    e.stopPropagation();

    const offset = Math.max(0, diffDays(start, timeline.start));
    const duration = Math.max(1, diffDays(end, start) + 1);
    dragRef.current = {
      etapaId: etapa.id,
      mode,
      startX: e.clientX,
      origOffset: offset,
      origDuration: duration,
      prevOffset: offset,
      prevDuration: duration,
    };
    forceUpdate((n) => n + 1);

    function onMove(me: MouseEvent) {
      if (!dragRef.current || !containerRef.current) return;
      const timelineWidth = containerRef.current.getBoundingClientRect().width - LABEL_W;
      if (timelineWidth <= 0) return;
      const pxPerDay = timelineWidth / totalDays;
      const deltaDays = Math.round((me.clientX - dragRef.current.startX) / pxPerDay);
      const current = dragRef.current;

      if (current.mode === "move") {
        current.prevOffset = Math.max(0, current.origOffset + deltaDays);
        current.prevDuration = current.origDuration;
      } else if (current.mode === "left") {
        const maxStart = current.origOffset + current.origDuration - 1;
        const nextOffset = Math.max(0, Math.min(maxStart, current.origOffset + deltaDays));
        current.prevOffset = nextOffset;
        current.prevDuration = Math.max(1, current.origDuration - (nextOffset - current.origOffset));
      } else {
        current.prevOffset = current.origOffset;
        current.prevDuration = Math.max(1, current.origDuration + deltaDays);
      }
      forceUpdate((n) => n + 1);
    }

    async function onUp() {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      const current = dragRef.current;
      dragRef.current = null;
      forceUpdate((n) => n + 1);
      if (!current) return;

      const nextStart = addCalendarDays(timeline.start, current.prevOffset);
      const nextEnd = addCalendarDays(nextStart, current.prevDuration - 1);
      setSavingId(current.etapaId);
      try {
        await onUpdateDates(current.etapaId, isoDate(nextStart), isoDate(nextEnd));
      } finally {
        setSavingId(null);
      }
    }

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  if (!scheduled.length) {
    return <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">Defina início e término das etapas para montar o Gantt.</div>;
  }

  return (
    <div className="select-none">
      <div className="mb-1 flex text-[10px] text-muted-foreground" style={{ paddingLeft: LABEL_W }}>
        <div className="relative h-5 flex-1 overflow-hidden">
          {ticks.map((day) => (
            <span key={day} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${(day / totalDays) * 100}%` }}>
              {addCalendarDays(timeline.start, day).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}
            </span>
          ))}
        </div>
      </div>

      <div ref={containerRef} className="overflow-hidden rounded-2xl border border-border bg-card">
        {scheduled.map((item, index) => {
          const start = dateValue(item.dataInicioPrevista)!;
          const end = dateValue(item.dataFimPrevista)!;
          const drag = dragRef.current?.etapaId === item.id ? dragRef.current : null;
          const baseOffset = Math.max(0, diffDays(start, timeline.start));
          const baseDuration = Math.max(1, diffDays(end, start) + 1);
          const offset = drag ? drag.prevOffset : baseOffset;
          const duration = drag ? drag.prevDuration : baseDuration;
          const left = (offset / totalDays) * 100;
          const width = Math.max(item.marco ? 1.2 : 0.8, (duration / totalDays) * 100);
          const critical = criticalIds.has(item.id);
          const isDragging = Boolean(drag);
          const isSaving = savingId === item.id;

          return (
            <div key={item.id} className={index < scheduled.length - 1 ? "flex items-center border-b border-border" : "flex items-center"} style={{ height: ROW_H }}>
              <div className="flex h-full shrink-0 items-center gap-2 border-r border-border bg-muted/40/70 px-3" style={{ width: LABEL_W }}>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-foreground">{item.nome}</p>
                  <p className="truncate text-[10px] text-muted-foreground">{item.marco ? "Marco" : item.responsavel || "Sem responsável"}</p>
                </div>
              </div>

              <div className="relative h-full flex-1">
                {ticks.map((day) => <div key={day} className="absolute inset-y-0 border-l border-border" style={{ left: `${(day / totalDays) * 100}%` }} />)}
                {todayOffset >= 0 && todayOffset < totalDays ? <div className="absolute inset-y-0 z-10 w-px bg-rose-400" style={{ left: `${(todayOffset / totalDays) * 100}%` }} /> : null}

                <div
                  title={item.marco ? "Marco do projeto" : "Arraste para mover · use as bordas para alterar início/fim"}
                  className={`absolute top-1/2 flex h-7 -translate-y-1/2 items-center rounded-full shadow-sm ${item.marco ? "cursor-default" : "cursor-grab active:cursor-grabbing"} ${isDragging ? "z-20 ring-2 ring-white ring-offset-1" : ""} ${isSaving ? "animate-pulse" : ""} ${critical ? "bg-rose-500" : "bg-violet-600"}`}
                  style={{ left: `${left}%`, width: `${Math.min(100 - left, width)}%`, minWidth: item.marco ? 10 : 18 }}
                  onMouseDown={(e) => startDrag(e, item, "move")}
                >
                  {!item.marco ? <div className="absolute inset-y-0 left-0 w-2 cursor-ew-resize rounded-l-full hover:bg-black/15" onMouseDown={(e) => startDrag(e, item, "left")} /> : null}
                  <div className="absolute inset-y-0 left-0 rounded-full bg-black/15 pointer-events-none" style={{ width: `${Math.min(100, item.percentualExecutado)}%` }} />
                  <span className="relative z-10 mx-auto px-2 text-[10px] font-bold text-white">{item.marco ? "◆" : `${item.percentualExecutado.toFixed(0)}%`}</span>
                  {!item.marco ? <div className="absolute inset-y-0 right-0 w-2 cursor-ew-resize rounded-r-full hover:bg-black/15" onMouseDown={(e) => startDrag(e, item, "right")} /> : null}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground">
        <span>Arraste a barra para mover a etapa · arraste as bordas para ajustar início/fim · linha vermelha = hoje.</span>
        <span className="font-medium text-rose-500">Vermelho = caminho crítico</span>
      </div>
    </div>
  );
}

export default function AdvancedSchedulePanel({ arqState }: Props) {
  const { projectCtx, setProjectCtx } = useWorkspaceProject();
  const meta = useMemo(() => projectMeta(arqState, projectCtx), [arqState, projectCtx]);
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [drafts, setDrafts] = useState<Record<string, EtapaDraft>>({});
  const [dependencyDrafts, setDependencyDrafts] = useState<Record<string, { predecessorId: string; tipo: Dependencia["tipo"]; defasagemDias: string }>>({});
  const [newEtapa, setNewEtapa] = useState<NewEtapaDraft>(EMPTY_NEW);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scheduleNotice, setScheduleNotice] = useState<string | null>(null);
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [levelingResources, setLevelingResources] = useState(false);
  const [calendar, setCalendar] = useState<WorkCalendar>({
    segunda: true, terca: true, quarta: true, quinta: true, sexta: true,
    sabado: false, domingo: false, horasDia: 8, feriados: [],
  });
  const [savingCalendar, setSavingCalendar] = useState(false);
  const [holidayDraft, setHolidayDraft] = useState("");
  const [baseline, setBaseline] = useState<BaselineBundle>({ baseline: null, etapas: [] });
  const [savingBaseline, setSavingBaseline] = useState(false);
  const [scenario, setScenario] = useState({ etapaId: "", extraPeople: "0", delayDays: "0", workSaturday: false });
  const [scenarioBusy, setScenarioBusy] = useState(false);
  const [applyingScenario, setApplyingScenario] = useState(false);
  const [scenarioResult, setScenarioResult] = useState<null | {
    inputs: { etapaId: string | null; extraPeople: number; delayDays: number; workSaturday: boolean };
    finishImpactDays: number;
    originalFinish: string | null;
    newFinish: string | null;
    originalLaborCost: number;
    scenarioLaborCost: number;
    laborCostImpact: number;
    changedStages: Array<{ etapaId: string; nome: string; startDeltaDays: number; endDeltaDays: number; newStart: string; newEnd: string }>;
  }>(null);

  const load = useCallback(async () => {
    if (!meta.id) { setLoading(false); return; }
    setLoading(true);
    setError(null);
    try {
      const ensured = await api<{ obra: any }>("/api/arch/construction/ensure", {
        method: "POST",
        body: JSON.stringify({ projectId: meta.id, name: meta.name, clientName: meta.clientName, budget: meta.budget, status: meta.status }),
      });
      const obraId = String(ensured.obra?.id ?? "");
      if (!obraId) throw new Error("Não foi possível vincular o projeto à obra.");
      if ((projectCtx as any)?.obraId !== obraId) setProjectCtx({ ...(projectCtx as any), id: meta.id, name: meta.name, obraId } as any);
      const [raw, calendarResult, baselineResult] = await Promise.all([
        api<any>(`/api/arch/construction/${obraId}`),
        api<{ calendar?: WorkCalendar }>(`/api/arch/construction/${obraId}/calendar`),
        api<BaselineBundle>(`/api/arch/construction/${obraId}/baseline`),
      ]);
      const etapas = (raw.etapas ?? []).map(normalizeEtapa);
      const dependencias = (raw.dependencias ?? []).map(normalizeDependencia);
      const compras = (raw.compras ?? []).map((item: any) => ({
        valorTotal: Number(item?.valorTotal ?? item?.valor_total ?? 0),
        status: item?.status ?? null,
        descricao: item?.descricao ?? null,
        fornecedor: item?.fornecedor ?? null,
        etapaNome: item?.etapaNome ?? item?.etapa_nome ?? null,
        dataNecessidade: item?.dataNecessidade ?? item?.data_necessidade_calculada ?? item?.data_necessidade ?? null,
        dataLimiteCompra: item?.dataLimiteCompra ?? item?.data_limite_compra ?? null,
        prazoFornecedorDias: Number(item?.prazoFornecedorDias ?? item?.prazo_fornecedor_dias ?? 0),
        riscoCronograma: item?.riscoCronograma ?? item?.risco_cronograma ?? null,
      }));
      setCalendar(calendarResult.calendar ?? {
        segunda: true, terca: true, quarta: true, quinta: true, sexta: true,
        sabado: false, domingo: false, horasDia: 8, feriados: [],
      });
      setBaseline(baselineResult ?? { baseline: null, etapas: [] });
      setBundle({
        obra: {
          id: obraId,
          nome: String(raw.obra?.nome ?? meta.name),
          orcamentoTotal: Number(raw.obra?.orcamentoTotal ?? raw.obra?.orcamento_total ?? 0),
          custoRealizado: Number(
            raw.obra?.custoRealizadoCalculado
            ?? raw.obra?.custo_realizado_calculado
            ?? raw.obra?.custoRealizado
            ?? raw.obra?.custo_realizado
            ?? 0
          ),
        },
        etapas,
        dependencias,
        compras,
        cpm: raw.cpm ?? null,
      });
      setDrafts(Object.fromEntries(etapas.map((etapa: Etapa) => [etapa.id, draftFrom(etapa)])));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao carregar o planejamento.");
    } finally {
      setLoading(false);
    }
  }, [meta.budget, meta.clientName, meta.id, meta.name, meta.status, projectCtx, setProjectCtx]);

  useEffect(() => { void load(); }, [load]);

  const metrics = useMemo(() => {
    const etapas = bundle?.etapas ?? [];
    const now = new Date();
    const totalExplicitWeight = etapas.reduce((sum, item) => sum + item.pesoFisico, 0);
    const totalCost = etapas.reduce((sum, item) => sum + item.custoPrevisto, 0);
    const weights = etapas.map((item) => {
      if (totalExplicitWeight > 0) return item.pesoFisico;
      if (totalCost > 0) return item.custoPrevisto;
      return etapas.length ? 1 : 0;
    });
    const totalWeight = weights.reduce((sum, value) => sum + value, 0) || 1;
    const planned = etapas.reduce((sum, item, index) => sum + plannedPercent(item, now) * weights[index]!, 0) / totalWeight;
    const actual = etapas.reduce((sum, item, index) => sum + item.percentualExecutado * weights[index]!, 0) / totalWeight;
    const earned = etapas.reduce((sum, item) => sum + item.custoPrevisto * item.percentualExecutado / 100, 0);
    const plannedCostEarned = etapas.reduce((sum, item) => sum + item.custoPrevisto * plannedPercent(item, now) / 100, 0);
    const overdue = etapas
      .filter((item) => item.percentualExecutado < 100 && dateValue(item.dataFimPrevista) && dateValue(item.dataFimPrevista)! < now)
      .map((item) => diffDays(now, dateValue(item.dataFimPrevista)!));
    const delayDays = overdue.length ? Math.max(...overdue) : 0;
    const ends = etapas.map((item) => dateValue(item.dataFimPrevista)).filter(Boolean) as Date[];
    const scheduledFinish = ends.length ? new Date(Math.max(...ends.map((date) => date.getTime()))) : null;
    const purchases = (bundle?.compras ?? []).reduce((sum, item) => sum + item.valorTotal, 0);
    return { planned, actual, totalCost, earned, plannedCostEarned, delayDays, scheduledFinish, purchases };
  }, [bundle]);

  const cpmById = useMemo(
    () => new Map((bundle?.cpm?.stages ?? []).map((stage) => [stage.etapaId, stage])),
    [bundle?.cpm],
  );

  const criticalIds = useMemo(
    () => new Set(bundle?.cpm?.valid ? bundle.cpm.criticalIds : []),
    [bundle?.cpm],
  );

  const baselineSummary = useMemo(() => {
    if (!baseline.baseline || !baseline.etapas.length || !bundle) {
      return {
        exists: false,
        originalCost: 0,
        currentCost: bundle?.etapas.reduce((sum, item) => sum + item.custoPrevisto, 0) ?? 0,
        costVariance: 0,
        originalFinish: null as Date | null,
        currentFinish: null as Date | null,
        finishVarianceDays: 0,
        changedStages: 0,
      };
    }

    const originalCost = baseline.etapas.reduce((sum, item) => sum + Number(item.custo_previsto ?? 0), 0);
    const currentCost = bundle.etapas.reduce((sum, item) => sum + item.custoPrevisto, 0);
    const originalEnds = baseline.etapas
      .map((item) => dateValue(item.data_fim_prevista ?? null))
      .filter(Boolean) as Date[];
    const currentEnds = bundle.etapas
      .map((item) => dateValue(item.dataFimPrevista))
      .filter(Boolean) as Date[];
    const originalFinish = originalEnds.length ? new Date(Math.max(...originalEnds.map((d) => d.getTime()))) : null;
    const currentFinish = currentEnds.length ? new Date(Math.max(...currentEnds.map((d) => d.getTime()))) : null;
    const finishVarianceDays = originalFinish && currentFinish ? diffDays(currentFinish, originalFinish) : 0;

    const baselineByEtapa = new Map(
      baseline.etapas.map((item) => [String(item.etapa_id ?? item.etapaId ?? ""), item]),
    );
    const changedStages = bundle.etapas.filter((item) => {
      const base = baselineByEtapa.get(item.id);
      if (!base) return false;
      return (
        (base.data_inicio_prevista ?? "") !== (item.dataInicioPrevista ?? "") ||
        (base.data_fim_prevista ?? "") !== (item.dataFimPrevista ?? "") ||
        Number(base.custo_previsto ?? 0) !== item.custoPrevisto
      );
    }).length;

    return {
      exists: true,
      originalCost,
      currentCost,
      costVariance: currentCost - originalCost,
      originalFinish,
      currentFinish,
      finishVarianceDays,
      changedStages,
    };
  }, [baseline, bundle]);

  const evm = useMemo(() => {
    if (!bundle) {
      return { bac: 0, pv: 0, ev: 0, ac: 0, cv: 0, sv: 0, cpi: 0, spi: 0, eac: 0, etc: 0, vac: 0 };
    }

    const now = new Date();
    const baselineById = new Map(
      baseline.etapas.map((item) => [String(item.etapa_id ?? item.etapaId ?? ""), item]),
    );

    const bac = baselineSummary.exists
      ? baselineSummary.originalCost
      : bundle.etapas.reduce((sum, item) => sum + item.custoPrevisto, 0);

    let pv = 0;
    let ev = 0;

    for (const etapa of bundle.etapas) {
      const base = baselineById.get(etapa.id);
      const budgetCost = base ? Number(base.custo_previsto ?? 0) : etapa.custoPrevisto;
      let plannedPct = 0;

      if (base) {
        plannedPct = plannedPercent({
          ...etapa,
          dataInicioPrevista: base.data_inicio_prevista ?? null,
          dataFimPrevista: base.data_fim_prevista ?? null,
          custoPrevisto: budgetCost,
        }, now);
      } else {
        plannedPct = plannedPercent(etapa, now);
      }

      pv += budgetCost * plannedPct / 100;
      ev += budgetCost * etapa.percentualExecutado / 100;
    }

    const ac = Math.max(0, Number(bundle.obra.custoRealizado ?? 0));
    const cv = ev - ac;
    const sv = ev - pv;
    const cpi = ac > 0 ? ev / ac : ev > 0 ? 1 : 0;
    const spi = pv > 0 ? ev / pv : ev > 0 ? 1 : 0;
    const eac = cpi > 0 ? bac / cpi : bac;
    const etc = Math.max(0, eac - ac);
    const vac = bac - eac;

    return { bac, pv, ev, ac, cv, sv, cpi, spi, eac, etc, vac };
  }, [baseline, baselineSummary.exists, baselineSummary.originalCost, bundle]);

  const procurementSummary = useMemo(() => {
    const compras = bundle?.compras ?? [];
    const overdue = compras.filter((item) => item.riscoCronograma === "atrasado");
    const attention = compras.filter((item) => item.riscoCronograma === "atencao");
    const noDate = compras.filter((item) => item.riscoCronograma === "sem_data");
    const open = compras.filter((item) => !["recebido", "cancelado", "concluido"].includes(String(item.status ?? "").toLowerCase()));
    return { overdue, attention, noDate, open };
  }, [bundle]);

  const resourceSummary = useMemo(() => {
    const etapas = bundle?.etapas ?? [];
    const laborCost = etapas.reduce((sum, item) => {
      const days = durationDays(item);
      return sum + days * Math.max(1, item.equipeQuantidade) * Math.max(0, item.horasDia) * Math.max(0, item.custoHoraPessoa);
    }, 0);

    const conflicts: Array<{ equipe: string; a: string; b: string }> = [];
    for (let i = 0; i < etapas.length; i++) {
      const a = etapas[i]!;
      const aStart = dateValue(a.dataInicioPrevista);
      const aEnd = dateValue(a.dataFimPrevista);
      if (!a.equipeNome || !aStart || !aEnd || a.marco) continue;
      for (let j = i + 1; j < etapas.length; j++) {
        const b = etapas[j]!;
        const bStart = dateValue(b.dataInicioPrevista);
        const bEnd = dateValue(b.dataFimPrevista);
        if (!b.equipeNome || !bStart || !bEnd || b.marco) continue;
        if (a.equipeNome.trim().toLowerCase() !== b.equipeNome.trim().toLowerCase()) continue;
        if (aStart <= bEnd && bStart <= aEnd) conflicts.push({ equipe: a.equipeNome, a: a.nome, b: b.nome });
      }
    }

    const allocatedPeople = etapas.reduce((sum, item) => sum + (item.equipeNome ? Math.max(1, item.equipeQuantidade) : 0), 0);
    return { laborCost, conflicts, allocatedPeople };
  }, [bundle]);

  const timeline = useMemo(() => {
    const dates = (bundle?.etapas ?? []).flatMap((item) => [dateValue(item.dataInicioPrevista), dateValue(item.dataFimPrevista)]).filter(Boolean) as Date[];
    if (!dates.length) return null;
    const start = new Date(Math.min(...dates.map((date) => date.getTime())));
    const end = new Date(Math.max(...dates.map((date) => date.getTime())));
    const span = Math.max(1, end.getTime() - start.getTime());
    return { start, end, span };
  }, [bundle]);

  async function simulateScenario() {
    if (!bundle) return;
    setScenarioBusy(true);
    setError(null);
    try {
      const result = await api<{
        inputs?: { etapaId?: string | null; extraPeople?: number; delayDays?: number; workSaturday?: boolean };
        finishImpactDays?: number;
        originalFinish?: string | null;
        newFinish?: string | null;
        originalLaborCost?: number;
        scenarioLaborCost?: number;
        laborCostImpact?: number;
        changedStages?: Array<{ etapaId: string; nome: string; startDeltaDays: number; endDeltaDays: number; newStart: string; newEnd: string }>;
      }>(`/api/arch/construction/${bundle.obra.id}/simulate-scenario`, {
        method: "POST",
        body: JSON.stringify({
          etapaId: scenario.etapaId || null,
          extraPeople: Number(scenario.extraPeople || 0),
          delayDays: Number(scenario.delayDays || 0),
          workSaturday: scenario.workSaturday,
        }),
      });
      setScenarioResult({
        inputs: {
          etapaId: result.inputs?.etapaId ?? (scenario.etapaId || null),
          extraPeople: Number(result.inputs?.extraPeople ?? scenario.extraPeople ?? 0),
          delayDays: Number(result.inputs?.delayDays ?? scenario.delayDays ?? 0),
          workSaturday: Boolean(result.inputs?.workSaturday ?? scenario.workSaturday),
        },
        finishImpactDays: Number(result.finishImpactDays ?? 0),
        originalFinish: result.originalFinish ?? null,
        newFinish: result.newFinish ?? null,
        originalLaborCost: Number(result.originalLaborCost ?? 0),
        scenarioLaborCost: Number(result.scenarioLaborCost ?? 0),
        laborCostImpact: Number(result.laborCostImpact ?? 0),
        changedStages: result.changedStages ?? [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao simular cenário.");
    } finally {
      setScenarioBusy(false);
    }
  }

  async function applyScenario() {
    if (!bundle || !scenarioResult) return;
    setApplyingScenario(true);
    setError(null);
    try {
      await api(`/api/arch/construction/${bundle.obra.id}/simulate-scenario`, {
        method: "POST",
        body: JSON.stringify({
          etapaId: scenarioResult.inputs.etapaId,
          extraPeople: scenarioResult.inputs.extraPeople,
          delayDays: scenarioResult.inputs.delayDays,
          workSaturday: scenarioResult.inputs.workSaturday,
          apply: true,
        }),
      });
      setScheduleNotice("Cenário aplicado ao cronograma. A linha de base original foi preservada para comparação.");
      setScenarioResult(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao aplicar cenário.");
    } finally {
      setApplyingScenario(false);
    }
  }

  async function generatePlanFromBudget() {
    if (!bundle || !meta.id) return;
    setGeneratingPlan(true);
    setError(null);
    setScheduleNotice(null);
    try {
      const result = await api<{
        createdCount?: number;
        updatedCount?: number;
        generated?: Array<{ name: string; itemCount: number; cost: number }>;
        startDate?: string | null;
        endDate?: string | null;
      }>(`/api/arch/construction/${bundle.obra.id}/plan-from-budget`, {
        method: "POST",
        body: JSON.stringify({
          projectId: meta.id,
          startDate: new Date().toISOString().slice(0, 10),
        }),
      });
      const total = Number(result?.createdCount ?? 0) + Number(result?.updatedCount ?? 0);
      setScheduleNotice(
        total > 0
          ? `Planejamento gerado a partir do orçamento: ${result?.createdCount ?? 0} etapa(s) criada(s) e ${result?.updatedCount ?? 0} atualizada(s).`
          : "O orçamento foi analisado, mas nenhuma etapa precisou ser criada ou atualizada.",
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao gerar planejamento a partir do orçamento.");
    } finally {
      setGeneratingPlan(false);
    }
  }

  async function createBaseline() {
    if (!bundle) return;
    setSavingBaseline(true);
    setError(null);
    try {
      const result = await api<BaselineBundle>(`/api/arch/construction/${bundle.obra.id}/baseline`, {
        method: "POST",
        body: JSON.stringify({
          nome: baseline.baseline ? "Nova linha de base" : "Linha de base inicial",
        }),
      });
      setBaseline(result);
      setScheduleNotice("Linha de base salva. A partir de agora o Arqdor compara o cronograma atual com o planejamento original.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar linha de base.");
    } finally {
      setSavingBaseline(false);
    }
  }

  async function saveCalendar() {
    if (!bundle) return;
    setSavingCalendar(true);
    setError(null);
    try {
      const result = await api<{ calendar: WorkCalendar }>(`/api/arch/construction/${bundle.obra.id}/calendar`, {
        method: "PUT",
        body: JSON.stringify(calendar),
      });
      setCalendar(result.calendar);
      setScheduleNotice("Calendário de trabalho salvo. O nivelamento de equipes passa a respeitar os dias úteis e feriados definidos.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar calendário de trabalho.");
    } finally {
      setSavingCalendar(false);
    }
  }

  function addHoliday() {
    const value = holidayDraft.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    setCalendar((current) => ({
      ...current,
      feriados: Array.from(new Set([...current.feriados, value])).sort(),
    }));
    setHolidayDraft("");
  }

  async function levelResources() {
    if (!bundle) return;
    setLevelingResources(true);
    setError(null);
    setScheduleNotice(null);
    try {
      const result = await api<{
        shiftedCount?: number;
        conflictsResolved?: Array<{ equipe: string; etapaId: string; nome: string; days: number }>;
        finishImpactDays?: number;
        originalFinish?: string | null;
        newFinish?: string | null;
      }>(`/api/arch/construction/${bundle.obra.id}/level-resources`, {
        method: "POST",
        body: JSON.stringify({ dryRun: false }),
      });
      const shifted = Number(result?.shiftedCount ?? 0);
      const impact = Number(result?.finishImpactDays ?? 0);
      setScheduleNotice(
        shifted > 0
          ? `Recursos nivelados: ${shifted} etapa(s) ajustada(s). Impacto no término da obra: ${impact > 0 ? "+" : ""}${impact} dia(s).`
          : "Nenhum deslocamento foi necessário. As equipes já estão niveladas.",
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao nivelar recursos.");
    } finally {
      setLevelingResources(false);
    }
  }

  async function createEtapa() {
    if (!bundle || !newEtapa.nome.trim()) return;
    setSaving("new"); setError(null);
    try {
      const created = await api<{ etapa: any }>(`/api/arch/construction/${bundle.obra.id}/etapas`, {
        method: "POST",
        body: JSON.stringify({
          nome: newEtapa.nome.trim(),
          ordem: bundle.etapas.length,
          dataInicioPrevista: newEtapa.dataInicioPrevista || null,
          dataFimPrevista: newEtapa.dataFimPrevista || null,
          responsavel: newEtapa.responsavel || null,
          equipeNome: newEtapa.equipeNome || null,
          equipeQuantidade: Number(newEtapa.equipeQuantidade || 1),
          horasDia: Number(newEtapa.horasDia || 8),
          custoHoraPessoa: Number(newEtapa.custoHoraPessoa || 0),
          produtividadeDia: Number(newEtapa.produtividadeDia || 0),
          custoPrevisto: Number(newEtapa.custoPrevisto || 0),
          pesoFisico: Number(newEtapa.pesoFisico || 0),
          marco: newEtapa.marco,
        }),
      });
      if (newEtapa.predecessorId && created.etapa?.id) {
        await api(`/api/arch/construction/${bundle.obra.id}/etapas/${created.etapa.id}/dependencias`, {
          method: "POST",
          body: JSON.stringify({ dependeDeEtapaId: newEtapa.predecessorId, tipo: newEtapa.tipo, defasagemDias: Number(newEtapa.defasagemDias || 0) }),
        });
      }
      setNewEtapa(EMPTY_NEW);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Erro ao criar etapa."); }
    finally { setSaving(null); }
  }

  async function updateEtapaDates(etapaId: string, dataInicioPrevista: string, dataFimPrevista: string) {
    if (!bundle) return;
    setError(null);
    setScheduleNotice(null);
    try {
      const result = await api<{ cascadedCount?: number; updated?: Array<{ etapaId: string; nome: string; cascading: boolean }> }>(
        `/api/arch/construction/${bundle.obra.id}/etapas/${etapaId}/reschedule`,
        {
          method: "POST",
          body: JSON.stringify({ dataInicioPrevista, dataFimPrevista }),
        },
      );
      const cascadedCount = Number(result?.cascadedCount ?? 0);
      setScheduleNotice(
        cascadedCount > 0
          ? `Cronograma recalculado: ${cascadedCount} etapa${cascadedCount === 1 ? "" : "s"} sucessora${cascadedCount === 1 ? "" : "s"} ajustada${cascadedCount === 1 ? "" : "s"} automaticamente.`
          : "Datas atualizadas. Nenhuma etapa sucessora precisou ser deslocada.",
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao atualizar datas do cronograma.");
      throw err;
    }
  }

  async function saveEtapa(etapaId: string) {
    if (!bundle) return;
    const draft = drafts[etapaId];
    if (!draft) return;
    setSaving(etapaId); setError(null); setScheduleNotice(null);
    try {
      await api(`/api/arch/construction/${bundle.obra.id}/etapas/${etapaId}`, {
        method: "PATCH",
        body: JSON.stringify({
          nome: draft.nome,
          responsavel: draft.responsavel,
          equipeNome: draft.equipeNome || null,
          equipeQuantidade: Number(draft.equipeQuantidade || 1),
          horasDia: Number(draft.horasDia || 8),
          custoHoraPessoa: Number(draft.custoHoraPessoa || 0),
          produtividadeDia: Number(draft.produtividadeDia || 0),
          custoPrevisto: Number(draft.custoPrevisto || 0),
          pesoFisico: Number(draft.pesoFisico || 0),
          marco: draft.marco,
          ...(!draft.dataInicioPrevista || !draft.dataFimPrevista
            ? { dataInicioPrevista: draft.dataInicioPrevista || null, dataFimPrevista: draft.dataFimPrevista || null }
            : {}),
        }),
      });

      if (draft.dataInicioPrevista && draft.dataFimPrevista) {
        const result = await api<{ cascadedCount?: number }>(
          `/api/arch/construction/${bundle.obra.id}/etapas/${etapaId}/reschedule`,
          {
            method: "POST",
            body: JSON.stringify({
              dataInicioPrevista: draft.dataInicioPrevista,
              dataFimPrevista: draft.dataFimPrevista,
            }),
          },
        );
        const cascadedCount = Number(result?.cascadedCount ?? 0);
        setScheduleNotice(
          cascadedCount > 0
            ? `Etapa salva e cronograma recalculado: ${cascadedCount} sucessora${cascadedCount === 1 ? "" : "s"} ajustada${cascadedCount === 1 ? "" : "s"}.`
            : "Etapa salva sem necessidade de deslocar sucessoras.",
        );
      }
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Erro ao atualizar etapa."); }
    finally { setSaving(null); }
  }

  async function addDependency(etapaId: string) {
    if (!bundle) return;
    const draft = dependencyDrafts[etapaId];
    if (!draft?.predecessorId) return;
    setSaving(`dep-${etapaId}`); setError(null);
    try {
      await api(`/api/arch/construction/${bundle.obra.id}/etapas/${etapaId}/dependencias`, {
        method: "POST",
        body: JSON.stringify({ dependeDeEtapaId: draft.predecessorId, tipo: draft.tipo, defasagemDias: Number(draft.defasagemDias || 0) }),
      });
      setDependencyDrafts((current) => ({ ...current, [etapaId]: { predecessorId: "", tipo: "FS", defasagemDias: "0" } }));
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Erro ao criar dependência."); }
    finally { setSaving(null); }
  }

  async function removeDependency(id: string) {
    if (!bundle) return;
    setSaving(`del-${id}`); setError(null);
    try {
      await api(`/api/arch/construction/${bundle.obra.id}/dependencias/${id}`, { method: "DELETE" });
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Erro ao remover dependência."); }
    finally { setSaving(null); }
  }

  if (!meta.id) return <div className="rounded-3xl border border-dashed p-8 text-center text-sm text-muted-foreground">Selecione um projeto para planejar a obra.</div>;
  if (loading) return <div className="p-8 text-sm text-muted-foreground">Carregando planejamento físico-financeiro…</div>;
  if (!bundle) return <div className="rounded-3xl border border-amber-500/30 bg-amber-500/10 p-6 text-sm text-amber-800 dark:text-amber-300">{error || "Não foi possível carregar o planejamento."}</div>;

  return (
    <div className="space-y-5">
      <section className="rounded-[32px] border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-violet-600">Planejamento físico-financeiro</p>
            <h2 className="mt-1 text-2xl font-semibold text-foreground">{bundle.obra.nome}</h2>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">Cronograma com dependências, caminho crítico, marcos, avanço previsto × realizado e custo produzido. O planejamento inicial pode ser gerado automaticamente a partir do orçamento atual.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={generatingPlan}
              onClick={() => void generatePlanFromBudget()}
              className="rounded-2xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {generatingPlan ? "Gerando planejamento…" : "Gerar planejamento do orçamento"}
            </button>
            <button
              type="button"
              disabled={levelingResources || resourceSummary.conflicts.length === 0}
              onClick={() => void levelResources()}
              className="rounded-2xl border border-violet-200 bg-violet-50 px-4 py-2 text-sm font-semibold text-violet-700 disabled:opacity-40"
            >
              {levelingResources ? "Nivelando equipes…" : "Nivelar equipes"}
            </button>
            <button type="button" onClick={() => void load()} className="rounded-2xl border border-border px-4 py-2 text-sm font-semibold text-foreground">Atualizar dados</button>
          </div>
        </div>
      </section>

      {error ? <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">{error}</div> : null}
      {scheduleNotice ? <div className="rounded-2xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-800">{scheduleNotice}</div> : null}

      <section className="rounded-[32px] border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-violet-600">Linha de base</p>
            <h3 className="mt-1 text-lg font-semibold text-foreground">Planejado original × atual × realizado</h3>
            <p className="mt-1 text-xs text-muted-foreground">Salva um snapshot do cronograma para medir desvios de prazo e custo após os replanejamentos.</p>
          </div>
          <button
            type="button"
            disabled={savingBaseline}
            onClick={() => void createBaseline()}
            className="rounded-2xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-sm font-semibold text-violet-700 disabled:opacity-50"
          >
            {savingBaseline ? "Salvando…" : baseline.baseline ? "Atualizar linha de base" : "Salvar linha de base"}
          </button>
        </div>

        {baselineSummary.exists ? (
          <div className="mt-4 grid gap-3 md:grid-cols-4">
            <Metric label="Custo original" value={money(baselineSummary.originalCost)} hint="snapshot da baseline" />
            <Metric
              label="Desvio de custo"
              value={money(baselineSummary.costVariance)}
              hint={`atual ${money(baselineSummary.currentCost)}`}
              danger={baselineSummary.costVariance > 0}
            />
            <Metric
              label="Desvio de prazo"
              value={`${baselineSummary.finishVarianceDays > 0 ? "+" : ""}${baselineSummary.finishVarianceDays} dias`}
              hint={baselineSummary.originalFinish ? `original ${baselineSummary.originalFinish.toLocaleDateString("pt-BR")}` : "sem término original"}
              danger={baselineSummary.finishVarianceDays > 0}
            />
            <Metric label="Etapas alteradas" value={String(baselineSummary.changedStages)} hint="datas ou custo diferentes da baseline" />
          </div>
        ) : (
          <div className="mt-4 rounded-2xl border border-dashed border-violet-200 bg-violet-50/50 p-4 text-sm text-violet-700">
            Nenhuma linha de base salva. Salve quando o planejamento estiver aprovado para preservar o cronograma original.
          </div>
        )}
      </section>

      <section className="rounded-[32px] border border-border bg-card p-5 shadow-sm">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-violet-600">Valor agregado</p>
          <h3 className="mt-1 text-lg font-semibold text-foreground">Controle executivo de custo e prazo</h3>
          <p className="mt-1 text-xs text-muted-foreground">PV = valor planejado, EV = valor agregado, AC = custo real. CPI e SPI abaixo de 1 indicam desempenho desfavorável.</p>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Metric label="BAC" value={money(evm.bac)} hint="orçamento da baseline" />
          <Metric label="PV" value={money(evm.pv)} hint="valor planejado até hoje" />
          <Metric label="EV" value={money(evm.ev)} hint="valor agregado" />
          <Metric label="AC" value={money(evm.ac)} hint="custo real" />
          <Metric label="EAC" value={money(evm.eac)} hint="estimativa no término" danger={evm.eac > evm.bac && evm.bac > 0} />
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Metric label="CPI" value={evm.cpi ? evm.cpi.toFixed(2) : "—"} hint="EV ÷ AC" danger={evm.cpi > 0 && evm.cpi < 1} />
          <Metric label="SPI" value={evm.spi ? evm.spi.toFixed(2) : "—"} hint="EV ÷ PV" danger={evm.spi > 0 && evm.spi < 1} />
          <Metric label="Variação custo" value={money(evm.cv)} hint="EV − AC" danger={evm.cv < 0} />
          <Metric label="Variação prazo" value={money(evm.sv)} hint="EV − PV" danger={evm.sv < 0} />
          <Metric label="ETC / VAC" value={`${money(evm.etc)} / ${money(evm.vac)}`} hint="a concluir / margem vs BAC" danger={evm.vac < 0} />
        </div>
      </section>

      <section className="rounded-[32px] border border-border bg-card p-5 shadow-sm">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-violet-600">Simulador de cenários</p>
          <h3 className="mt-1 text-lg font-semibold text-foreground">E se mudarmos equipe, calendário ou prazo?</h3>
          <p className="mt-1 text-xs text-muted-foreground">Simulação sem gravação. Compare impacto em término e custo de mão de obra antes de replanejar.</p>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-[1.3fr_160px_160px_auto_auto] lg:items-end">
          <label className="text-[11px] font-semibold text-muted-foreground">
            Etapa
            <select value={scenario.etapaId} onChange={(e) => setScenario((current) => ({ ...current, etapaId: e.target.value }))} className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm">
              <option value="">Todas / apenas calendário</option>
              {bundle.etapas.filter((item) => !item.marco).map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}
            </select>
          </label>
          <label className="text-[11px] font-semibold text-muted-foreground">
            Pessoas +/-
            <input type="number" min="-20" max="50" value={scenario.extraPeople} onChange={(e) => setScenario((current) => ({ ...current, extraPeople: e.target.value }))} className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm" />
          </label>
          <label className="text-[11px] font-semibold text-muted-foreground">
            Atraso na etapa
            <div className="mt-1 flex items-center gap-2">
              <input type="number" min="0" max="365" value={scenario.delayDays} onChange={(e) => setScenario((current) => ({ ...current, delayDays: e.target.value }))} className="w-full rounded-xl border border-border px-3 py-2 text-sm" />
              <span className="text-xs text-muted-foreground">dias</span>
            </div>
          </label>
          <label className={`flex h-10 cursor-pointer items-center gap-2 rounded-xl border px-3 text-xs font-semibold ${scenario.workSaturday ? "border-violet-200 bg-violet-50 text-violet-700" : "border-border bg-card text-muted-foreground"}`}>
            <input type="checkbox" checked={scenario.workSaturday} onChange={(e) => setScenario((current) => ({ ...current, workSaturday: e.target.checked }))} />
            Trabalhar sábado
          </label>
          <button type="button" disabled={scenarioBusy} onClick={() => void simulateScenario()} className="h-10 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-50">
            {scenarioBusy ? "Simulando…" : "Simular"}
          </button>
        </div>

        {scenarioResult ? (
          <div className="mt-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Metric
                label="Impacto no término"
                value={`${scenarioResult.finishImpactDays > 0 ? "+" : ""}${scenarioResult.finishImpactDays} dias`}
                hint={scenarioResult.newFinish ? `novo término ${new Date(`${scenarioResult.newFinish}T12:00:00`).toLocaleDateString("pt-BR")}` : "sem término"}
                danger={scenarioResult.finishImpactDays > 0}
              />
              <Metric label="Mão de obra atual" value={money(scenarioResult.originalLaborCost)} hint="cenário vigente" />
              <Metric
                label="Mão de obra cenário"
                value={money(scenarioResult.scenarioLaborCost)}
                hint={`variação ${money(scenarioResult.laborCostImpact)}`}
                danger={scenarioResult.laborCostImpact > 0}
              />
              <Metric label="Etapas impactadas" value={String(scenarioResult.changedStages.length)} hint="mudanças de datas simuladas" />
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-violet-100 bg-violet-50/60 px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-violet-800">Cenário pronto para decisão</p>
                <p className="text-[11px] text-violet-600">Ao aplicar, o cronograma atual será atualizado e a baseline permanecerá intacta.</p>
              </div>
              <button
                type="button"
                disabled={applyingScenario}
                onClick={() => void applyScenario()}
                className="rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {applyingScenario ? "Aplicando…" : "Aplicar este cenário"}
              </button>
            </div>

            {scenarioResult.changedStages.length ? (
              <div className="mt-3 overflow-hidden rounded-2xl border border-border">
                <div className="grid grid-cols-[1fr_90px_90px_110px] gap-2 bg-muted/40 px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <span>Etapa</span><span>Início Δ</span><span>Fim Δ</span><span>Novo fim</span>
                </div>
                {scenarioResult.changedStages.slice(0, 10).map((item) => (
                  <div key={item.etapaId} className="grid grid-cols-[1fr_90px_90px_110px] gap-2 border-t border-border px-3 py-2 text-xs text-muted-foreground">
                    <span className="truncate font-medium text-foreground">{item.nome}</span>
                    <span>{item.startDeltaDays > 0 ? "+" : ""}{item.startDeltaDays}d</span>
                    <span>{item.endDeltaDays > 0 ? "+" : ""}{item.endDeltaDays}d</span>
                    <span>{new Date(`${item.newEnd}T12:00:00`).toLocaleDateString("pt-BR")}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-3 rounded-2xl bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">O cenário não altera as datas atuais do cronograma.</div>
            )}
          </div>
        ) : null}
      </section>

      <section className="rounded-[32px] border border-border bg-card p-5 shadow-sm">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-violet-600">Compras × cronograma</p>
          <h3 className="mt-1 text-lg font-semibold text-foreground">Risco de suprimentos por etapa</h3>
          <p className="mt-1 text-xs text-muted-foreground">A data limite é calculada pela necessidade da etapa menos o prazo do fornecedor.</p>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Compras abertas" value={String(procurementSummary.open.length)} hint="ainda não concluídas" />
          <Metric label="Atrasadas" value={String(procurementSummary.overdue.length)} hint="data limite já passou" danger={procurementSummary.overdue.length > 0} />
          <Metric label="Atenção 7 dias" value={String(procurementSummary.attention.length)} hint="prazo de compra próximo" danger={procurementSummary.attention.length > 0} />
          <Metric label="Sem data" value={String(procurementSummary.noDate.length)} hint="sem etapa/data de necessidade" danger={procurementSummary.noDate.length > 0} />
        </div>

        {(procurementSummary.overdue.length || procurementSummary.attention.length) ? (
          <div className="mt-3 overflow-hidden rounded-2xl border border-border">
            <div className="grid grid-cols-[1fr_1fr_110px_110px] gap-2 bg-muted/40 px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              <span>Compra</span><span>Etapa</span><span>Limite</span><span>Risco</span>
            </div>
            {[...procurementSummary.overdue, ...procurementSummary.attention].slice(0, 10).map((item, index) => (
              <div key={`${item.descricao ?? "compra"}-${index}`} className="grid grid-cols-[1fr_1fr_110px_110px] gap-2 border-t border-border px-3 py-2 text-xs">
                <span className="truncate font-medium text-foreground">{item.descricao ?? "Compra"}</span>
                <span className="truncate text-muted-foreground">{item.etapaNome ?? "Sem etapa"}</span>
                <span className="text-muted-foreground">{item.dataLimiteCompra ? new Date(`${item.dataLimiteCompra}T12:00:00`).toLocaleDateString("pt-BR") : "—"}</span>
                <span className={item.riscoCronograma === "atrasado" ? "font-semibold text-rose-700" : "font-semibold text-amber-700 dark:text-amber-300"}>
                  {item.riscoCronograma === "atrasado" ? "Atrasado" : "Atenção"}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <section className="rounded-[32px] border border-border bg-card p-5 shadow-sm">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-violet-600">CPM · caminho crítico</p>
          <h3 className="mt-1 text-lg font-semibold text-foreground">Folga e datas cedo/tarde calculadas pela rede</h3>
          <p className="mt-1 text-xs text-muted-foreground">ES/EF = início/fim mais cedo · LS/LF = início/fim mais tarde · folga total zero identifica atividades críticas.</p>
        </div>

        {bundle.cpm?.valid ? (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Metric label="Duração CPM" value={`${bundle.cpm.projectDurationDays} dias úteis`} hint={bundle.cpm.projectFinish ? `término ${new Date(`${bundle.cpm.projectFinish}T12:00:00`).toLocaleDateString("pt-BR")}` : "sem término"} />
              <Metric label="Etapas críticas" value={String(bundle.cpm.criticalIds.length)} hint="folga total = 0" danger={bundle.cpm.criticalIds.length > 0} />
              <Metric
                label="Maior folga total"
                value={`${Math.max(0, ...bundle.cpm.stages.map((stage) => stage.totalFloatDays))} dias`}
                hint="capacidade máxima de atraso sem afetar o fim"
              />
              <Metric
                label="Menor folga livre"
                value={`${bundle.cpm.stages.length ? Math.min(...bundle.cpm.stages.map((stage) => stage.freeFloatDays)) : 0} dias`}
                hint="atraso sem empurrar sucessoras"
              />
            </div>

            <div className="mt-3 overflow-hidden rounded-2xl border border-border">
              <div className="grid grid-cols-[1.4fr_90px_90px_90px_90px_90px_90px] gap-2 bg-muted/40 px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                <span>Etapa</span><span>ES</span><span>EF</span><span>LS</span><span>LF</span><span>Folga total</span><span>Folga livre</span>
              </div>
              {bundle.cpm.stages.map((stage) => (
                <div key={stage.etapaId} className={`grid grid-cols-[1.4fr_90px_90px_90px_90px_90px_90px] gap-2 border-t border-border px-3 py-2 text-xs ${stage.critical ? "bg-rose-50/50" : ""}`}>
                  <span className={`truncate font-medium ${stage.critical ? "text-rose-700" : "text-foreground"}`}>{stage.nome}</span>
                  <span>{new Date(`${stage.earlyStart}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</span>
                  <span>{new Date(`${stage.earlyFinish}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</span>
                  <span>{new Date(`${stage.lateStart}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</span>
                  <span>{new Date(`${stage.lateFinish}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</span>
                  <span className={stage.critical ? "font-semibold text-rose-700" : "text-muted-foreground"}>{stage.totalFloatDays}d</span>
                  <span>{stage.freeFloatDays}d</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="mt-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-300">
            {bundle.cpm?.error ?? "Defina datas e dependências válidas para calcular o CPM."}
          </div>
        )}
      </section>

      <section className="rounded-[32px] border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-violet-600">Calendário de trabalho</p>
            <h3 className="mt-1 text-lg font-semibold text-foreground">Dias úteis, jornada e feriados</h3>
            <p className="mt-1 text-xs text-muted-foreground">Usado pelo nivelamento para calcular duração e deslocamentos em dias de trabalho.</p>
          </div>
          <button
            type="button"
            disabled={savingCalendar}
            onClick={() => void saveCalendar()}
            className="rounded-2xl bg-muted px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {savingCalendar ? "Salvando…" : "Salvar calendário"}
          </button>
        </div>

        <div className="mt-4 grid gap-4 xl:grid-cols-[1.4fr_160px_1fr]">
          <div>
            <p className="text-[11px] font-semibold text-muted-foreground">Dias de trabalho</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {([
                ["segunda","Seg"],["terca","Ter"],["quarta","Qua"],["quinta","Qui"],["sexta","Sex"],["sabado","Sáb"],["domingo","Dom"],
              ] as const).map(([key,label]) => (
                <label key={key} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${calendar[key] ? "border-violet-200 bg-violet-50 text-violet-700" : "border-border bg-card text-muted-foreground"}`}>
                  <input
                    type="checkbox"
                    checked={calendar[key]}
                    onChange={(e) => setCalendar((current) => ({ ...current, [key]: e.target.checked }))}
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>
          <label className="text-[11px] font-semibold text-muted-foreground">
            Jornada padrão
            <div className="mt-2 flex items-center gap-2">
              <input
                type="number"
                min="0.5"
                max="24"
                step="0.5"
                value={calendar.horasDia}
                onChange={(e) => setCalendar((current) => ({ ...current, horasDia: Number(e.target.value || 8) }))}
                className="w-full rounded-xl border border-border px-3 py-2 text-sm"
              />
              <span className="text-xs text-muted-foreground">h/dia</span>
            </div>
          </label>
          <div>
            <p className="text-[11px] font-semibold text-muted-foreground">Feriados / dias sem trabalho</p>
            <div className="mt-2 flex gap-2">
              <input
                type="date"
                value={holidayDraft}
                onChange={(e) => setHolidayDraft(e.target.value)}
                className="min-w-0 flex-1 rounded-xl border border-border px-3 py-2 text-sm"
              />
              <button type="button" onClick={addHoliday} className="rounded-xl border border-border px-3 py-2 text-xs font-semibold">Adicionar</button>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {calendar.feriados.map((date) => (
                <button
                  key={date}
                  type="button"
                  title="Remover feriado"
                  onClick={() => setCalendar((current) => ({ ...current, feriados: current.feriados.filter((item) => item !== date) }))}
                  className="rounded-full bg-muted/40 px-2.5 py-1 text-[10px] text-muted-foreground hover:bg-rose-50 hover:text-rose-700"
                >
                  {new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR")} ×
                </button>
              ))}
              {!calendar.feriados.length ? <span className="text-[10px] text-muted-foreground">Nenhum feriado cadastrado.</span> : null}
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <Metric label="Previsto hoje" value={`${metrics.planned.toFixed(0)}%`} hint="avanço planejado" />
        <Metric label="Realizado" value={`${metrics.actual.toFixed(0)}%`} hint={`${(metrics.actual - metrics.planned).toFixed(0)} p.p. vs plano`} danger={metrics.actual + 1 < metrics.planned} />
        <Metric label="Atraso máximo" value={`${metrics.delayDays} dias`} hint="etapas vencidas" danger={metrics.delayDays > 0} />
        <Metric label="Custo previsto" value={money(metrics.totalCost)} hint="etapas planejadas" />
        <Metric label="Valor produzido" value={money(metrics.earned)} hint={`previsto hoje ${money(metrics.plannedCostEarned)}`} />
        <Metric label="Compras" value={money(metrics.purchases)} hint={metrics.scheduledFinish ? `término ${metrics.scheduledFinish.toLocaleDateString("pt-BR")}` : "sem término definido"} />
      </section>

      <section className="grid gap-3 md:grid-cols-3">
        <Metric label="Pessoas alocadas" value={String(resourceSummary.allocatedPeople)} hint="soma das equipes por etapa" />
        <Metric label="Mão de obra planejada" value={money(resourceSummary.laborCost)} hint="dias × pessoas × horas × custo/h" />
        <Metric label="Conflitos de equipe" value={String(resourceSummary.conflicts.length)} hint="mesma equipe em atividades simultâneas" danger={resourceSummary.conflicts.length > 0} />
      </section>

      {resourceSummary.conflicts.length ? (
        <section className="rounded-3xl border border-rose-200 bg-rose-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-rose-800">Sobrecarga de recursos detectada</p>
              <p className="mt-0.5 text-[11px] text-rose-600">O nivelamento move somente etapas pendentes, preservando atividades em andamento ou concluídas.</p>
            </div>
            <button
              type="button"
              disabled={levelingResources}
              onClick={() => void levelResources()}
              className="rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              {levelingResources ? "Nivelando…" : "Resolver conflitos"}
            </button>
          </div>
          <div className="mt-2 space-y-1 text-xs text-rose-700">
            {resourceSummary.conflicts.slice(0, 8).map((conflict, index) => (
              <p key={`${conflict.equipe}-${index}`}><b>{conflict.equipe}</b>: {conflict.a} × {conflict.b}</p>
            ))}
          </div>
        </section>
      ) : null}

      <section className="grid gap-5 2xl:grid-cols-[430px_1fr]">
        <div className="rounded-[32px] border border-border bg-card p-5 shadow-sm">
          <h3 className="text-lg font-semibold">Adicionar etapa ou marco</h3>
          <p className="mt-1 text-xs text-muted-foreground">O peso físico é opcional. Se ficar zerado, o sistema usa o custo como peso; sem custo, divide igualmente.</p>
          <div className="mt-4 space-y-3">
            <input value={newEtapa.nome} onChange={(e) => setNewEtapa((v) => ({ ...v, nome: e.target.value }))} placeholder="Ex.: Fundação" className="w-full rounded-2xl border border-border px-4 py-2.5 text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-muted-foreground">Início<input type="date" value={newEtapa.dataInicioPrevista} onChange={(e) => setNewEtapa((v) => ({ ...v, dataInicioPrevista: e.target.value }))} className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm" /></label>
              <label className="text-xs text-muted-foreground">Término<input type="date" value={newEtapa.dataFimPrevista} onChange={(e) => setNewEtapa((v) => ({ ...v, dataFimPrevista: e.target.value }))} className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm" /></label>
            </div>
            <input value={newEtapa.responsavel} onChange={(e) => setNewEtapa((v) => ({ ...v, responsavel: e.target.value }))} placeholder="Responsável" className="w-full rounded-2xl border border-border px-4 py-2.5 text-sm" />
            <div className="rounded-2xl border border-border p-3">
              <p className="text-xs font-semibold text-muted-foreground">Recursos da etapa</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <input value={newEtapa.equipeNome} onChange={(e) => setNewEtapa((v) => ({ ...v, equipeNome: e.target.value }))} placeholder="Equipe / recurso" className="rounded-xl border border-border px-3 py-2 text-sm" />
                <input type="number" min="1" value={newEtapa.equipeQuantidade} onChange={(e) => setNewEtapa((v) => ({ ...v, equipeQuantidade: e.target.value }))} placeholder="Pessoas" className="rounded-xl border border-border px-3 py-2 text-sm" />
                <input type="number" min="0.5" max="24" step="0.5" value={newEtapa.horasDia} onChange={(e) => setNewEtapa((v) => ({ ...v, horasDia: e.target.value }))} placeholder="Horas/dia" className="rounded-xl border border-border px-3 py-2 text-sm" />
                <input type="number" min="0" step="0.01" value={newEtapa.custoHoraPessoa} onChange={(e) => setNewEtapa((v) => ({ ...v, custoHoraPessoa: e.target.value }))} placeholder="R$/hora/pessoa" className="rounded-xl border border-border px-3 py-2 text-sm" />
                <input type="number" min="0" step="0.001" value={newEtapa.produtividadeDia} onChange={(e) => setNewEtapa((v) => ({ ...v, produtividadeDia: e.target.value }))} placeholder="Produtividade/dia" className="col-span-2 rounded-xl border border-border px-3 py-2 text-sm" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-muted-foreground">Custo previsto<input type="number" min="0" value={newEtapa.custoPrevisto} onChange={(e) => setNewEtapa((v) => ({ ...v, custoPrevisto: e.target.value }))} className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm" /></label>
              <label className="text-xs text-muted-foreground">Peso físico %<input type="number" min="0" max="100" value={newEtapa.pesoFisico} onChange={(e) => setNewEtapa((v) => ({ ...v, pesoFisico: e.target.value }))} className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm" /></label>
            </div>
            <label className="flex items-center gap-2 rounded-2xl bg-muted/40 px-3 py-2 text-sm"><input type="checkbox" checked={newEtapa.marco} onChange={(e) => setNewEtapa((v) => ({ ...v, marco: e.target.checked }))} /> É um marco do projeto</label>
            {bundle.etapas.length ? <div className="rounded-2xl border border-border p-3"><p className="text-xs font-semibold text-muted-foreground">Dependência inicial (opcional)</p><select value={newEtapa.predecessorId} onChange={(e) => setNewEtapa((v) => ({ ...v, predecessorId: e.target.value }))} className="mt-2 w-full rounded-xl border border-border px-3 py-2 text-sm"><option value="">Sem predecessora</option>{bundle.etapas.map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}</select><div className="mt-2 grid grid-cols-2 gap-2"><select value={newEtapa.tipo} onChange={(e) => setNewEtapa((v) => ({ ...v, tipo: e.target.value as Dependencia["tipo"] }))} className="rounded-xl border border-border px-3 py-2 text-sm"><option value="FS">Término → Início</option><option value="SS">Início → Início</option><option value="FF">Término → Término</option><option value="SF">Início → Término</option></select><input type="number" value={newEtapa.defasagemDias} onChange={(e) => setNewEtapa((v) => ({ ...v, defasagemDias: e.target.value }))} placeholder="Folga dias" className="rounded-xl border border-border px-3 py-2 text-sm" /></div></div> : null}
            <button disabled={saving === "new" || !newEtapa.nome.trim()} onClick={() => void createEtapa()} className="w-full rounded-2xl bg-violet-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{saving === "new" ? "Salvando…" : "Adicionar ao cronograma"}</button>
          </div>
        </div>

        <div className="space-y-5">
          <div className="rounded-[32px] border border-border bg-card p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-semibold">Linha do tempo</h3><p className="text-xs text-muted-foreground">O destaque identifica o caminho crítico calculado pelas dependências e durações.</p></div>{timeline ? <span className="text-xs text-muted-foreground">{timeline.start.toLocaleDateString("pt-BR")} → {timeline.end.toLocaleDateString("pt-BR")}</span> : null}</div>
            <div className="mt-5">
              {timeline ? (
                <DraggableScheduleGantt etapas={bundle.etapas} timeline={timeline} criticalIds={criticalIds} onUpdateDates={updateEtapaDates} />
              ) : (
                <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">Adicione etapas com datas para montar o Gantt.</div>
              )}
            </div>
          </div>

          <div className="rounded-[32px] border border-border bg-card p-5 shadow-sm">
            <h3 className="text-lg font-semibold">Curva físico-financeira</h3>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div><div className="flex justify-between text-xs"><span>Físico previsto</span><b>{metrics.planned.toFixed(1)}%</b></div><div className="mt-2 h-3 overflow-hidden rounded-full bg-muted/40"><div className="h-full rounded-full bg-muted" style={{ width: `${Math.min(100, metrics.planned)}%` }} /></div><div className="mt-3 flex justify-between text-xs"><span>Físico realizado</span><b>{metrics.actual.toFixed(1)}%</b></div><div className="mt-2 h-3 overflow-hidden rounded-full bg-muted/40"><div className="h-full rounded-full bg-violet-600" style={{ width: `${Math.min(100, metrics.actual)}%` }} /></div></div>
              <div><div className="flex justify-between text-xs"><span>Financeiro previsto até hoje</span><b>{money(metrics.plannedCostEarned)}</b></div><div className="mt-2 h-3 overflow-hidden rounded-full bg-muted/40"><div className="h-full rounded-full bg-muted" style={{ width: `${metrics.totalCost ? Math.min(100, metrics.plannedCostEarned / metrics.totalCost * 100) : 0}%` }} /></div><div className="mt-3 flex justify-between text-xs"><span>Valor produzido</span><b>{money(metrics.earned)}</b></div><div className="mt-2 h-3 overflow-hidden rounded-full bg-muted/40"><div className="h-full rounded-full bg-emerald-500/15" style={{ width: `${metrics.totalCost ? Math.min(100, metrics.earned / metrics.totalCost * 100) : 0}%` }} /></div></div>
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        {bundle.etapas.map((etapa) => {
          const draft = drafts[etapa.id] ?? draftFrom(etapa);
          const deps = bundle.dependencias.filter((dep) => dep.etapaId === etapa.id);
          const depDraft = dependencyDrafts[etapa.id] ?? { predecessorId: "", tipo: "FS" as const, defasagemDias: "0" };
          const critical = criticalIds.has(etapa.id);
          const cpmStage = cpmById.get(etapa.id);
          return (
            <article key={etapa.id} className={`rounded-[28px] border bg-card p-5 shadow-sm ${critical ? "border-rose-200" : "border-border"}`}>
              <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                <div className="flex-1">
                  <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${critical ? "bg-rose-50 text-rose-700" : "bg-muted/40 text-muted-foreground"}`}>{critical ? "Caminho crítico" : statusLabel(etapa.status)}</span>{etapa.marco ? <span className="rounded-full bg-violet-50 px-2.5 py-1 text-[10px] font-bold uppercase text-violet-700">Marco</span> : null}<span className="text-xs text-muted-foreground">Executado {etapa.percentualExecutado.toFixed(0)}%</span>{cpmStage ? <span className="text-xs text-muted-foreground">Folga total {cpmStage.totalFloatDays}d · livre {cpmStage.freeFloatDays}d</span> : null}</div>
                  <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-6">
                    <label className="xl:col-span-2 text-[11px] font-medium text-muted-foreground">Etapa<input value={draft.nome} onChange={(e) => setDrafts((all) => ({ ...all, [etapa.id]: { ...draft, nome: e.target.value } }))} className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm font-semibold" /></label>
                    <label className="text-[11px] font-medium text-muted-foreground">Início<input type="date" value={draft.dataInicioPrevista} onChange={(e) => setDrafts((all) => ({ ...all, [etapa.id]: { ...draft, dataInicioPrevista: e.target.value } }))} className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm" /></label>
                    <label className="text-[11px] font-medium text-muted-foreground">Término<input type="date" value={draft.dataFimPrevista} onChange={(e) => setDrafts((all) => ({ ...all, [etapa.id]: { ...draft, dataFimPrevista: e.target.value } }))} className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm" /></label>
                    <label className="text-[11px] font-medium text-muted-foreground">Custo previsto<input type="number" min="0" value={draft.custoPrevisto} onChange={(e) => setDrafts((all) => ({ ...all, [etapa.id]: { ...draft, custoPrevisto: e.target.value } }))} className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm" /></label>
                    <label className="text-[11px] font-medium text-muted-foreground">Peso %<input type="number" min="0" max="100" value={draft.pesoFisico} onChange={(e) => setDrafts((all) => ({ ...all, [etapa.id]: { ...draft, pesoFisico: e.target.value } }))} className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm" /></label>
                  </div>
                  <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_auto] lg:items-end"><label className="text-[11px] font-medium text-muted-foreground">Responsável<input value={draft.responsavel} onChange={(e) => setDrafts((all) => ({ ...all, [etapa.id]: { ...draft, responsavel: e.target.value } }))} placeholder="Pessoa ou equipe" className="mt-1 w-full rounded-xl border border-border px-3 py-2 text-sm" /></label><label className="flex h-10 items-center gap-2 rounded-xl bg-muted/40 px-3 text-xs"><input type="checkbox" checked={draft.marco} onChange={(e) => setDrafts((all) => ({ ...all, [etapa.id]: { ...draft, marco: e.target.checked } }))} /> Marco</label></div>
                  {!draft.marco ? (
                    <div className="mt-3 rounded-2xl bg-muted/40 p-3">
                      <div className="grid gap-2 md:grid-cols-5">
                        <label className="text-[11px] text-muted-foreground">Equipe<input value={draft.equipeNome} onChange={(e) => setDrafts((all) => ({ ...all, [etapa.id]: { ...draft, equipeNome: e.target.value } }))} placeholder="Ex.: Equipe ICF" className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2 text-sm" /></label>
                        <label className="text-[11px] text-muted-foreground">Pessoas<input type="number" min="1" value={draft.equipeQuantidade} onChange={(e) => setDrafts((all) => ({ ...all, [etapa.id]: { ...draft, equipeQuantidade: e.target.value } }))} className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2 text-sm" /></label>
                        <label className="text-[11px] text-muted-foreground">Horas/dia<input type="number" min="0.5" max="24" step="0.5" value={draft.horasDia} onChange={(e) => setDrafts((all) => ({ ...all, [etapa.id]: { ...draft, horasDia: e.target.value } }))} className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2 text-sm" /></label>
                        <label className="text-[11px] text-muted-foreground">R$/hora/pessoa<input type="number" min="0" step="0.01" value={draft.custoHoraPessoa} onChange={(e) => setDrafts((all) => ({ ...all, [etapa.id]: { ...draft, custoHoraPessoa: e.target.value } }))} className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2 text-sm" /></label>
                        <label className="text-[11px] text-muted-foreground">Produtividade/dia<input type="number" min="0" step="0.001" value={draft.produtividadeDia} onChange={(e) => setDrafts((all) => ({ ...all, [etapa.id]: { ...draft, produtividadeDia: e.target.value } }))} className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2 text-sm" /></label>
                      </div>
                      <p className="mt-2 text-[10px] text-muted-foreground">Custo de mão de obra estimado nesta etapa: {money(durationDays(etapa) * Number(draft.equipeQuantidade || 1) * Number(draft.horasDia || 8) * Number(draft.custoHoraPessoa || 0))}</p>
                    </div>
                  ) : null}
                </div>
                <button type="button" disabled={saving === etapa.id} onClick={() => void saveEtapa(etapa.id)} className="rounded-2xl bg-muted px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving === etapa.id ? "Salvando…" : "Salvar etapa"}</button>
              </div>

              <div className="mt-5 border-t border-border pt-4">
                <p className="text-xs font-semibold text-foreground">Dependências</p>
                <div className="mt-2 flex flex-wrap gap-2">{deps.map((dep) => { const predecessor = bundle.etapas.find((item) => item.id === dep.dependeDeEtapaId); return <button key={dep.id} title="Clique para remover" onClick={() => void removeDependency(dep.id)} className="rounded-full bg-muted/40 px-3 py-1.5 text-xs text-foreground hover:bg-rose-50 hover:text-rose-700">{predecessor?.nome || "Etapa"} · {dep.tipo}{dep.defasagemDias ? ` · ${dep.defasagemDias > 0 ? "+" : ""}${dep.defasagemDias}d` : ""} ×</button>; })}{!deps.length ? <span className="text-xs text-muted-foreground">Sem predecessoras.</span> : null}</div>
                <div className="mt-3 grid gap-2 md:grid-cols-[1fr_180px_110px_auto]"><select value={depDraft.predecessorId} onChange={(e) => setDependencyDrafts((all) => ({ ...all, [etapa.id]: { ...depDraft, predecessorId: e.target.value } }))} className="rounded-xl border border-border px-3 py-2 text-sm"><option value="">Adicionar predecessora…</option>{bundle.etapas.filter((item) => item.id !== etapa.id).map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}</select><select value={depDraft.tipo} onChange={(e) => setDependencyDrafts((all) => ({ ...all, [etapa.id]: { ...depDraft, tipo: e.target.value as Dependencia["tipo"] } }))} className="rounded-xl border border-border px-3 py-2 text-sm"><option value="FS">Término → Início</option><option value="SS">Início → Início</option><option value="FF">Término → Término</option><option value="SF">Início → Término</option></select><input type="number" value={depDraft.defasagemDias} onChange={(e) => setDependencyDrafts((all) => ({ ...all, [etapa.id]: { ...depDraft, defasagemDias: e.target.value } }))} placeholder="Folga" className="rounded-xl border border-border px-3 py-2 text-sm" /><button disabled={!depDraft.predecessorId || saving === `dep-${etapa.id}`} onClick={() => void addDependency(etapa.id)} className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-2 text-sm font-semibold text-violet-700 disabled:opacity-50">Vincular</button></div>
                {deps.length ? <p className="mt-2 text-[10px] text-muted-foreground">Tipos: {deps.map((dep) => `${dep.tipo} = ${dependencyLabel(dep.tipo)}`).filter((value, index, all) => all.indexOf(value) === index).join(" · ")}</p> : null}
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
