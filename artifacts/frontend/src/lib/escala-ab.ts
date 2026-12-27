export const GRUPOS = ["Cozinha M", "Cozinha N", "Salão M", "Salão N", "Salão P", "Confeitaria M", "Confeitaria N", "Quiosque"] as const;
export const JANELAS = ["07:30–16:54", "13:26–22:50", "06:00–17:24", "13:56–23:20", "19:00–23:00", "04:00–15:24", "11:56–21:20", "07:00–19:30"];

/** Jornada padrão (8h24 + 1h de intervalo) por setor/turno, usada na importação. */
export const HORARIOS: Record<string, { start: string; breakStart: string; breakEnd: string; end: string }> = {
  "Cozinha M": { start: "07:30", breakStart: "11:30", breakEnd: "12:30", end: "16:54" },
  "Cozinha N": { start: "13:26", breakStart: "17:26", breakEnd: "18:26", end: "22:50" },
  "Salão M": { start: "06:00", breakStart: "10:00", breakEnd: "11:00", end: "15:24" },
  "Salão N": { start: "13:56", breakStart: "17:56", breakEnd: "18:56", end: "23:20" },
  "Salão P": { start: "19:00", breakStart: "", breakEnd: "", end: "23:00" },
  "Confeitaria M": { start: "04:00", breakStart: "08:00", breakEnd: "09:00", end: "13:24" },
  "Confeitaria N": { start: "11:56", breakStart: "15:56", breakEnd: "16:56", end: "21:20" },
  Quiosque: { start: "07:00", breakStart: "11:00", breakEnd: "12:00", end: "16:24" },
};

export function horarioDoGrupo(sector: string, shift: string) {
  return HORARIOS[sector === "Quiosque" ? "Quiosque" : `${sector} ${shift}`] ?? HORARIOS["Salão M"]!;
}

/** Horário excepcional de um colaborador em uma data específica. */
export type HorarioOverride = { start?: string; end?: string; breakStart?: string; breakEnd?: string };

export type EscalaStaff = {
  modeloRegime?:string;
  name: string;
  role: string;
  sector: string;
  shift: string;
  regime: string;
  start: string;
  breakStart: string;
  breakEnd: string;
  end: string;
  sunday: number;
  schedule: string[];
  /** Exceções por data (YYYY-MM-DD), sem alterar o horário padrão do mês. */
  overrides?: Record<string, HorarioOverride>;
};

export type EscalaDia = { date: string; pax: number; morning: number; targets: number[] };
export type ServicoExtra = { realizado?:boolean; local:string; entrada:string; saida:string; valor:number };
export type EscalaExtra = { groups?:number[]; servicos?:Record<string,ServicoExtra>; bookings?: Record<string,number>; name: string; phone: string; role: string; group: number; days: number[]; notes: string };
export type StatusAprovacao = "rascunho" | "aprovado" | "publicado";
export type EscalaAprovacao = { status: StatusAprovacao; by?: string; at?: string; note?: string };
export const ROTULOS_APROVACAO: Record<StatusAprovacao, string> = { rascunho: "Rascunho", aprovado: "Aprovado", publicado: "Publicado" };
export type GrupoEscala = { setor:string; turno:string; inicio:string; fim:string; manha:boolean };
export const regimesBase = ["5x2 integral","5x2 parcial","12x36","Extra"];
export type ModeloRegime = {nome:string; regra:string};
const padraoEscala: GrupoEscala[] = GRUPOS.map((nome,i)=>{
  const [setor,turno=""] = nome.split(" ");
  const [inicio,fim] = JANELAS[i]!.split("–");
  return {setor:setor!,turno,inicio:inicio!,fim:fim!,manha:turno==="M"};
});
export function catalogoEscala(s:Pick<EscalaState,"gruposEscala"> = {}) {
  const lista = s.gruposEscala ?? padraoEscala;
  const setoresCobertura = Array.from(new Set(lista.map(g=>g.setor)));
  const GRUPOS = lista.map(g=>[g.setor,g.turno].filter(Boolean).join(" "));
  const JANELAS = lista.map(g=>g.inicio+"–"+g.fim);
  const setoresDoExtra = setoresCobertura.map(setor=>({setor,turnos:lista.flatMap((g,i)=>
    g.setor===setor?[{g:i,rotulo:g.turno==="M"?"Manhã":g.turno==="N"?"Noite":g.turno==="P"?"Parcial":g.turno||"Único"}]:[])}));
  return {lista,GRUPOS,JANELAS,setoresCobertura,setoresDoExtra};
}

export function configurarGrupo(s:EscalaState, indice:number, novo:GrupoEscala) {
  const {lista}=catalogoEscala(s);
  const anterior=lista[indice];
  const setor=novo.setor.trim().replace(/\s+/g," ");
  const turno=novo.turno.trim().replace(/\s+/g," ");
  const igual=(a:string,b:string)=>a.localeCompare(b,"pt-BR",{sensitivity:"base"})===0;
  if(!setor || setor.length>39 || igual(setor,"Todos") || turno.length>20 || (!turno && anterior?.turno!=="")) throw Error("Informe um setor e um turno válidos.");
  if(!HORA_VALIDA.test(novo.inicio)||!HORA_VALIDA.test(novo.fim)||novo.inicio<"04:00"||novo.inicio>=novo.fim) throw Error("A janela deve começar a partir de 04:00 e terminar depois da entrada, no mesmo dia.");
  if(!anterior && (indice!==lista.length || lista.length>=20)) throw Error("A integração de escalas aceita até 20 combinações de setor e turno.");
  if(lista.some(g=>g.setor!==anterior?.setor && g.setor!==setor && igual(g.setor,setor)) ||
    (anterior && setor!==anterior.setor && lista.some(g=>g.setor===setor))) throw Error("Já existe um setor com esse nome. Selecione o setor existente.");
  if(lista.some((g,i)=>i!==indice && (g.setor===setor || g.setor===anterior?.setor) && igual(g.turno,turno))) throw Error("Turno já cadastrado nesse setor.");
  const grupos=lista.map(g=>({...g}));
  if(anterior){
    for(const g of grupos) if(g.setor===anterior.setor) g.setor=setor;
  }
  grupos[indice]={...novo,setor,turno};
  if(new Set(grupos.map(g=>(g.setor+" "+g.turno).toLocaleLowerCase().trim())).size!==grupos.length) throw Error("Essa combinação já existe.");
  if(anterior){
    for(const p of s.staff) if(p.sector===anterior.setor){
      if(grupoIndice(p,s)===indice && (anterior.turno || turno)) p.shift=turno;
      p.sector=setor;
    }
  }else{
    for(const dia of s.days) dia.targets.push(0);
    (s.matrix??=matrizPadrao()).forEach(row=>row.push(0));
    (s.minimums??=minimosPadrao()).push(0);
  }
  s.gruposEscala=grupos;
}

export type EscalaState = {
  gruposEscala?: GrupoEscala[];
  cargosEscala?: string[];
  modelosRegime?: ModeloRegime[];
  start: string;
  cost: number;
  staff: EscalaStaff[];
  days: EscalaDia[];
  offPairs?: string[][];
  criticalPairs: string[][];
  rates: { weekday: number; weekend: number; holiday: number };
  holidays: Record<string, boolean>;
  extraPeople: EscalaExtra[];
  /** Fluxo de aprovação/publicação (rascunho → aprovado → publicado). */
  approval?: EscalaAprovacao;
  /** Base de metas por faixa de Pax (4 níveis × 8 grupos). */
  matrix?: number[][];
  /** Mínimo de meta por grupo/dia (8 posições). */
  minimums?: number[];
};

const DIA = 86400000;
export const dataDe = (start: string, offset: number) => new Date(new Date(`${start}T12:00:00`).getTime() + offset * DIA);
export const rotuloDia = (state: EscalaState, d: number) => dataDe(state.start, d).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
export const diaSemana = (state: EscalaState, d: number) => dataDe(state.start, d).toLocaleDateString("pt-BR", { weekday: "short" });
export const chaveData = (state: EscalaState, d: number) => {
  const x = dataDe(state.start, d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};
export const domingo = (state: EscalaState, d: number) => dataDe(state.start, d).getDay() === 0;

/** Quantidade de dias do mês do período (28–31). */
export function diasNoMes(start: string): number {
  const d = new Date(`${start}T12:00:00`);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

/** Intervalos do calendário com fim exclusivo. Nos limites do mês só há dados locais. */
export function semanasCalendario(start: string) {
  const total = diasNoMes(start);
  const faixas: {inicio:number; fim:number}[] = [];
  for (let inicio=0; inicio<total;) {
    const fim = Math.min(total, inicio + 7 - dataDe(start,inicio).getDay());
    faixas.push({inicio,fim});
    inicio=fim;
  }
  return faixas;
}

function semanaDe(start:string,dia:number) {
  return semanasCalendario(start).find(f=>dia>=f.inicio && dia<f.fim) ?? {inicio:0,fim:0};
}

/** Semana do mês (0-based) que contém hoje; 0 quando o período não é o mês atual. */
export function semanaDoMes(start: string): number {
  const d = new Date(`${start}T12:00:00`);
  const hoje = new Date();
  if (hoje.getFullYear() !== d.getFullYear() || hoje.getMonth() !== d.getMonth()) return 0;
  return Math.floor((d.getDay() + hoje.getDate() - 1) / 7);
}

export const NIVEIS = ["até 50", "até 100", "até 150", "acima de 150"] as const;

/** Matriz padrão de metas por faixa de Pax (4 níveis × 8 grupos). */
export const MATRIZ_METAS: number[][] = [
  [3, 3, 3, 2, 1, 2, 1, 1],
  [3, 4, 4, 3, 1, 2, 2, 1],
  [4, 4, 5, 3, 1, 3, 2, 1],
  [5, 5, 6, 4, 2, 3, 3, 1],
];
export const matrizPadrao = () => MATRIZ_METAS.map((r) => [...r]);
export const minimosPadrao = () => GRUPOS.map(() => 0);

export function estadoInicial(start: string): EscalaState {
  return {
    start,
    cost: 120,
    staff: [],
    days: Array.from({ length: 35 }, (_, d) => {
      const date = dataDe(start, d);
      return {
        date: `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}`,
        pax: 0,
        morning: 0,
        targets: Array(GRUPOS.length).fill(0),
      };
    }),
    criticalPairs: [],
    rates: { weekday: 120, weekend: 120, holiday: 120 },
    holidays: {},
    extraPeople: [],
    approval: { status: "rascunho" },
    matrix: matrizPadrao(),
    minimums: minimosPadrao(),
  };
}

/**
 * Muda a janela de 35 dias para outro período mantendo equipe, horários,
 * regimes, tarifas, pares críticos e extras. Ocupação, metas e feriados do
 * período anterior são zerados; as folgas (T/F) são preservadas para ajuste.
 */
export function trocarPeriodo(state: EscalaState, novoInicio: string): EscalaState {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(novoInicio)) return state;
  return {
    ...state,
    start: novoInicio,
    days: estadoInicial(novoInicio).days.map(d=>({...d,targets:catalogoEscala(state).lista.map(()=>0)})),
    staff: state.staff.map((s) => ({ ...s, overrides: {}, schedule: s.schedule.map((v, d) => v === "—" ? (s.regime === "12x36" ? (s.schedule.findIndex(x=>x==="T") % 2 === d % 2 ? "T" : "F") : "F") : v) })),
    criticalPairs: state.criticalPairs.map((p) => [...p]),
    rates: { ...state.rates },
    holidays: {},
    extraPeople: state.extraPeople.map((e) => ({ ...e, servicos:{}, bookings: {}, days: [...e.days] })),
    approval: { status: "rascunho" },
  };
}

const HORA_VALIDA = /^([01]\d|2[0-3]):[0-5]\d$/;

function normalizarOverrides(input: unknown): Record<string, HorarioOverride> {
  if (!input || typeof input !== "object") return {};
  const out: Record<string, HorarioOverride> = {};
  for (const [date, valor] of Object.entries(input as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !valor || typeof valor !== "object") continue;
    const bruto = valor as Record<string, unknown>;
    const horario: HorarioOverride = {};
    for (const key of ["start", "breakStart", "breakEnd", "end"] as const) {
      const hora = bruto[key];
      if (typeof hora === "string" && HORA_VALIDA.test(hora)) horario[key] = hora;
    }
    if (Object.keys(horario).length) out[date] = horario;
  }
  return out;
}

/** Horário efetivo do colaborador na data: exceção do dia ou horário padrão. */
export function horarioStaffNoDia(state: EscalaState, staff: EscalaStaff, d: number) {
  const override = staff.overrides?.[chaveData(state, d)];
  return {
    start: override?.start ?? staff.start,
    breakStart: override?.breakStart ?? staff.breakStart,
    breakEnd: override?.breakEnd ?? staff.breakEnd,
    end: override?.end ?? staff.end,
  };
}

export function normalizarEstado(input: unknown, fallbackStart: string): EscalaState {
  const raw = (input && typeof input === "object" ? input : {}) as Partial<EscalaState>;
  const base = estadoInicial(typeof raw.start === "string" ? raw.start : fallbackStart);
  const gruposEscala = Array.isArray(raw.gruposEscala) && raw.gruposEscala.length>=8 && raw.gruposEscala.length<=20 &&
    raw.gruposEscala.every(g=>g && typeof g.setor==="string" && typeof g.turno==="string" && HORA_VALIDA.test(g.inicio) && HORA_VALIDA.test(g.fim)) ? raw.gruposEscala : undefined;
  const {GRUPOS}=catalogoEscala({gruposEscala});
  if(gruposEscala) for(const dia of base.days)dia.targets=GRUPOS.map(()=>0);
  const staff = Array.isArray(raw.staff) ? raw.staff.filter((s): s is EscalaStaff => Boolean(s && typeof s === "object")) : [];
  return {
    ...base,
    ...raw, gruposEscala,
    cargosEscala:Array.isArray(raw.cargosEscala)?raw.cargosEscala.filter(c=>typeof c==="string"):[],
    modelosRegime:Array.isArray(raw.modelosRegime)?raw.modelosRegime.filter(m=>m && typeof m.nome==="string" && regimesBase.includes(m.regra)):[],
    start: typeof raw.start === "string" ? raw.start : fallbackStart,
    cost: Number.isFinite(Number(raw.cost)) ? Number(raw.cost) : 120,
    staff: staff.map((s) => ({
      name: String(s.name ?? ""),
      modeloRegime: s.modeloRegime,
      role: String(s.role ?? ""),
      sector: String(s.sector ?? "Salão"),
      shift: String(s.shift ?? "M"),
      regime: String(s.regime ?? "5x2 integral"),
      start: String(s.start ?? "08:00"),
      breakStart: String(s.breakStart ?? "12:00"),
      breakEnd: String(s.breakEnd ?? "13:00"),
      end: String(s.end ?? "17:24"),
      sunday: Number(s.sunday ?? 1),
      schedule: Array.isArray(s.schedule) && s.schedule.length === 35 ? s.schedule.map((v) => (v === "FT" ? "FT" : v === "—" ? "—" : v === "T" ? "T" : "F")) : base.days.map((_, d) => d % 7 < 5 ? "T" : "F"),
      overrides: normalizarOverrides(s.overrides),
    })),
    days: Array.isArray(raw.days) && raw.days.length === 35
      ? raw.days.map((d, i) => ({
          date: typeof d.date === "string" ? d.date : base.days[i]!.date,
          pax: Number.isFinite(Number(d.pax)) ? Number(d.pax) : 0,
          morning: Number.isFinite(Number(d.morning)) ? Number(d.morning) : 0,
          targets: GRUPOS.map((_,i)=>Number(d.targets?.[i])||0),
        }))
      : base.days,
    offPairs: Array.isArray(raw.offPairs) ? raw.offPairs.filter(p => Array.isArray(p) && p.length === 2 && p.every(v => typeof v === "string")) : [],
    criticalPairs: Array.isArray(raw.criticalPairs) ? raw.criticalPairs.map((p) => (Array.isArray(p) ? p.map(String) : [])).filter((p) => p.length > 0) : [],
    rates: {
      weekday: Number(raw.rates?.weekday ?? raw.cost ?? 120),
      weekend: Number(raw.rates?.weekend ?? raw.cost ?? 120),
      holiday: Number(raw.rates?.holiday ?? raw.cost ?? 120),
    },
    holidays: raw.holidays && typeof raw.holidays === "object" ? raw.holidays : {},
    extraPeople: Array.isArray(raw.extraPeople) ? raw.extraPeople.map((e) => ({
      name: String(e.name ?? ""),
      servicos: Object.fromEntries(Object.entries(e.servicos ?? {}).filter(([date,v])=>
        /^\d{4}-\d{2}-\d{2}$/.test(date) && v && typeof v.local==="string" &&
        [v.entrada,v.saida].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) &&
        Number.isFinite(v.valor) && v.valor>=0)),
      bookings: Object.fromEntries(Object.entries(e.bookings ?? {}).filter(([date,g]) =>
        /^\d{4}-\d{2}-\d{2}$/.test(date) && typeof g==="number" && Number.isInteger(g) && g>=0 && g<GRUPOS.length)),
      phone: String(e.phone ?? ""),
      role: String(e.role ?? ""),
      group: Number(e.group ?? 2),
      groups: gruposExtra(e).filter(g=>g<GRUPOS.length),
      days: Array.isArray(e.days) ? e.days.map(Number) : [0, 1, 2, 3, 4, 5, 6],
      notes: String(e.notes ?? ""),
    })) : [],
    approval: (() => {
      const a = raw.approval && typeof raw.approval === "object" ? raw.approval as EscalaAprovacao : null;
      const status: StatusAprovacao = a && (a.status === "aprovado" || a.status === "publicado") ? a.status : "rascunho";
      return {
        status,
        ...(typeof a?.by === "string" && a.by ? { by: a.by } : {}),
        ...(typeof a?.at === "string" && a.at ? { at: a.at } : {}),
        ...(typeof a?.note === "string" && a.note ? { note: a.note } : {}),
      };
    })(),
    matrix: Array.isArray(raw.matrix) && raw.matrix.length === 4 && raw.matrix.every((linha) => Array.isArray(linha) && linha.length === GRUPOS.length && linha.every((v) => Number.isFinite(Number(v))))
      ? raw.matrix.map((linha) => linha.map((v) => Math.max(0, Math.round(Number(v)))))
      : matrizPadrao().map(row=>GRUPOS.map((_,i)=>row[i]??0)),
    minimums: Array.isArray(raw.minimums) && raw.minimums.length === GRUPOS.length
      ? raw.minimums.map((v) => Math.max(0, Math.round(Number(v) || 0)))
      : GRUPOS.map(()=>0),
  };
}

export function minutos(time: string): number {
  if (!/^\d{2}:\d{2}$/.test(time)) return NaN;
  const [h, m] = time.split(":").map(Number);
  return h < 24 && m < 60 ? h * 60 + m : NaN;
}

export function minutosTrabalho(s: EscalaStaff): number {
  const a = minutos(s.start), b = minutos(s.end), c = minutos(s.breakStart), d = minutos(s.breakEnd);
  if (!Number.isFinite(a + b) || b <= a) return NaN;
  if (!s.breakStart && !s.breakEnd) return b - a;
  if (!Number.isFinite(c + d) || c < a || d < c || d > b) return NaN;
  return b - a - (d - c);
}

export function fmtHoras(m: number): string {
  return Number.isFinite(m) ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}` : "Revisar";
}

export function grupoIndice(s: EscalaStaff, estado?:EscalaState): number {
  if(estado?.gruposEscala){
    const i=estado.gruposEscala.findIndex(g=>g.setor===s.sector && g.turno===s.shift);
    return i>=0?i:estado.gruposEscala.findIndex(g=>g.setor===s.sector && !g.turno);
  }
  const key = s.sector === "Quiosque" ? "Quiosque" : `${s.sector} ${s.shift}`;
  return GRUPOS.indexOf(key as (typeof GRUPOS)[number]);
}

export function gruposExtra(p:Pick<EscalaExtra,"group"|"groups">){
  const grupos=Array.isArray(p.groups)?p.groups.filter(g=>Number.isInteger(g)&&g>=0&&g<20):[];
  return Array.isArray(p.groups) ? Array.from(new Set(grupos)) : [Number(p.group??2)];
}

export function funcoesExtra(texto:string){
  const nomes=texto.split(";").map(t=>t.trim()).filter(Boolean);
  return nomes.filter((t,i)=>nomes.findIndex(n=>n.toLowerCase()===t.toLowerCase())===i);
}

export function vagasExtras(state: EscalaState) {
  const contatos = state.extraPeople.map((p,i)=>({p,i}));
  return contar(state).slice(0,diasNoMes(state.start)).map((c,d)=>{
    const date = chaveData(state,d);
    const weekday = dataDe(state.start,d).getDay();
    return c.extras.map((meta,g)=>{
      const alocados = contatos.filter(({p})=>p.bookings?.[date]===g);
      const livres = contatos.filter(({p})=>p.name.trim() && p.bookings?.[date]===undefined && p.days.includes(weekday))
        .sort((a,b)=>Number(gruposExtra(b.p).includes(g))-Number(gruposExtra(a.p).includes(g)) || a.p.name.localeCompare(b.p.name,"pt-BR"));
      return {date,g,meta,fixos:c.ativos[g],alocados,livres,faltam:Math.max(0,meta-alocados.length)};
    });
  });
}

export function contar(state: EscalaState) {
  const {GRUPOS}=catalogoEscala(state);
  return state.days.map((day, d) => {
    const ativos = GRUPOS.map(() => 0);
    state.staff.forEach((s) => {
      const g = grupoIndice(s,state);
      if (s.schedule[d] === "T" && g >= 0) ativos[g] += 1;
    });
    const extras = ativos.map((v, g) => Math.max(0, day.targets[g] - v));
    return { ativos, extras, total: ativos.reduce((a, b) => a + b, 0), totalExtras: extras.reduce((a, b) => a + b, 0) };
  });
}

export function metasDoDia(morning: number, pax: number, matrix: number[][] = MATRIZ_METAS, minimums: number[] = [], lista=padraoEscala): number[] {
  const level = (p: number) => p <= 50 ? 0 : p <= 100 ? 1 : p <= 150 ? 2 : 3;
  return lista.map((g, j) => {
    const p = g.manha ? morning : pax;
    const base = matrix[level(p)]?.[j] ?? MATRIZ_METAS[level(p)]![j]!;
    let value = Number(base) || 0;
    if (p > 200 && [0, 1, 2, 3, 5, 6].includes(j)) value += Math.ceil((p - 200) / 50);
    return Math.max(value, Number(minimums[j] ?? 0));
  });
}

export function metaDia(state: EscalaState, d: number) {
  const day = state.days[d];
  day.targets = metasDoDia(day.morning, day.pax, state.matrix, state.minimums,state.gruposEscala);
}

export function gerarMetas(state: EscalaState) {
  state.days.forEach((_, d) => metaDia(state, d));
}

const diaDaSemana = (state: EscalaState, d: number) => dataDe(state.start, d).getDay();

/**
 * Gera a escala 5x2 do mês: mínimo de 2 folgas por semana completa e pelo menos
 * um domingo de folga por colaborador. Semanas entre meses recebem folgas proporcionais.
 * 12x36 é preservado. "5x2 parcial" recebe 3 folgas por semana.
 */
export function impedimento(state: EscalaState, name: string, day: number) {
  const peers = (state.offPairs ?? []).filter(p => p.includes(name)).flat();
  return state.staff.find(s => s.name !== name && peers.includes(s.name) && s.schedule[day] === "F")?.name;
}

export function gerarEscala(state: EscalaState) {
  const total = diasNoMes(state.start);
  const semanas = semanasCalendario(state.start);
  const domingos = Array.from({ length: total }, (_, d) => d).filter((d) => diaDaSemana(state, d) === 0);
  const domingosCompletos = domingos.filter(d => d + 7 <= total);

  for (const staff of state.staff) {
    if (staff.regime === "12x36" || staff.schedule.slice(0,total).some(v => v === "—" || v === "FT")) continue;
    for (let d = 0; d < 35; d += 1) staff.schedule[d] = d < total ? "T" : "F";
  }

  state.staff.forEach((staff, idx) => {
    if (staff.regime === "12x36" || staff.schedule.slice(0,total).some(v => v === "—" || v === "FT")) return;
    const folgasPorSemana = staff.regime === "5x2 parcial" ? 3 : 2;
    const livre = (d:number) => !impedimento(state, staff.name, d);
    const alvo = domingosCompletos.map((_,i)=>domingosCompletos[(idx+i)%domingosCompletos.length]!).find(livre)
      ?? domingosCompletos[idx % domingosCompletos.length] ?? null;

    for (const [w,{inicio,fim}] of semanas.entries()) {
      const tamanho=fim-inicio;
      if (tamanho<7) {
        const minimo = Math.round(tamanho*folgasPorSemana/7);
        const parciais = Array.from({length:tamanho},(_,i)=>inicio+(idx+i)%tamanho)
          .sort((a,b)=>Number(livre(b))-Number(livre(a)));
        for (const d of parciais.slice(0,minimo)) staff.schedule[d]="F";
        continue;
      }
      const dias = Array.from({ length: 7 }, (_, i) => inicio + i);
      const domingo = dias.find((d) => diaDaSemana(state, d) === 0) ?? null;
      const escolhidos: number[] = [];
      if (alvo !== null && alvo >= inicio && alvo < inicio + 7 && domingo !== null) escolhidos.push(domingo);
      const opcoes = dias.filter(d => d !== domingo);
      const candidatos = opcoes.filter(livre).length >= folgasPorSemana - escolhidos.length ? opcoes.filter(livre) : opcoes;
      const base = (idx * 2 + w) % candidatos.length;
      for (let k = 0; escolhidos.length < folgasPorSemana && k < candidatos.length; k += 1) {
        const d = candidatos[(base + k) % candidatos.length]!;
        if (!escolhidos.includes(d)) escolhidos.push(d);
      }
      for (const d of escolhidos) staff.schedule[d] = "F";
    }

    if (domingos.length > 0 && !domingos.some((d) => staff.schedule[d] === "F")) {
      const alvoForcado = domingos[0]!;
      const {inicio,fim:limite}=semanaDe(state.start,alvoForcado);
      const fim=limite-1;
      const troca = Array.from({ length: fim - inicio + 1 }, (_, i) => inicio + i)
        .find((d) => d !== alvoForcado && staff.schedule[d] === "F" && diaDaSemana(state, d) !== 0);
      if (troca !== undefined) staff.schedule[troca] = "T";
      staff.schedule[alvoForcado] = "F";
    }
  });

  for (let d = 0; d < total; d += 1) {
    if (state.staff.some((s) => s.schedule[d] === "T")) continue;
    const podeMover = (p:typeof state.staff[number], x:number) =>
      x!==d && diaDaSemana(state,x)!==0 && p.schedule[x]==="T" && !impedimento(state,p.name,x)
      && state.staff.some(q=>q!==p && q.schedule[x]==="T")
      && (!domingo(state,d) || domingos.some(outro=>outro!==d && p.schedule[outro]==="F"));
    const {inicio,fim:limite}=semanaDe(state.start,d);
    const fim=limite-1;
    const pessoa = state.staff.find((s) => s.regime !== "12x36" && !s.schedule.slice(0,total).some(v => v === "—" || v === "FT") && s.schedule[d] === "F" &&
      Array.from({ length: fim - inicio + 1 }, (_, i) => inicio + i)
        .some((x) => podeMover(s,x)));
    if (!pessoa) continue;
    const destino = Array.from({ length: fim - inicio + 1 }, (_, i) => inicio + i)
      .find((x) => podeMover(pessoa,x));
    if (destino === undefined) continue;
    pessoa.schedule[d] = "T";
    pessoa.schedule[destino] = "F";
  }
}

/** Avisos que não bloqueiam o salvamento (setores sem colaboradores). */
export function avisosEscala(state: EscalaState): string[] {
  return catalogoEscala(state).setoresCobertura
    .filter((setor) => !state.staff.some((p) => p.sector === setor))
    .map((setor) => `${setor}: sem colaboradores`);
}

/** Pendências que impedem salvar: 2 folgas/semana, domingo no mês e cobertura diária. */
export function problemasEscala(state: EscalaState): string[] {
  if (state.staff.length === 0) return [];
  const total = diasNoMes(state.start);
  const semanas = semanasCalendario(state.start);
  const domingos = Array.from({ length: total }, (_, d) => d).filter((d) => diaDaSemana(state, d) === 0);
  const out: string[] = [];
  const staff = state.staff;
  const hojeFolgas = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const primeiroDia = Math.max(0, Math.round((Date.parse(hojeFolgas) - Date.parse(state.start)) / 86400000));
  for (const [a,b] of state.offPairs ?? []) {
    const first = staff.filter(s => s.name === a);
    const second = staff.filter(s => s.name === b);
    if (!a?.trim() || !b?.trim() || a === b || first.length !== 1 || second.length !== 1) {
      out.push("Revise o par de folgas (nome ausente ou repetido): " + a + " / " + b);
      continue;
    }
    const dates = Array.from({length:total},(_,d)=>d)
      .filter(d => d >= primeiroDia && first[0]!.schedule[d] === "F" && second[0]!.schedule[d] === "F");
    if (dates.length) out.push(a + " e " + b + " • folgas simultâneas nos dias " + dates.map(d=>d+1).join(", "));
  }
  for (const staff of state.staff) {
    if (staff.regime === "12x36") continue;
    const nome = staff.name || "Sem nome";
    for (const [w,{inicio,fim}] of semanas.entries()) {
      if(fim-inicio<7) continue;
      const semana = staff.schedule.slice(inicio,fim);
      if (semana.every(v => v === "—")) continue;
      const folgas = semana.filter(v => v === "F").length;
      if (folgas < 2) out.push(`${nome}: semana ${w + 1} com ${folgas} folga(s) (mínimo 2)`);
    }
    if (domingos.some(d => staff.schedule[d] !== "—") && !domingos.some((d) => staff.schedule[d] === "F")) {
      out.push(`${nome}: sem domingo de folga no mês`);
    }
  }
  for (let d = 0; d < total; d += 1) {
    if (state.staff.some(s => s.schedule[d] !== "—") && !state.staff.some((s) => s.schedule[d] === "T")) out.push(`${rotuloDia(state, d)}: todos os colaboradores de folga`);
  }
  return out;
}


/** Resumo dos dias com cobertura abaixo da meta (extras necessários). */
export function alertasCobertura(state: EscalaState): string[] {
  const total = diasNoMes(state.start);
  const dias = contar(state).slice(0, total)
    .map((c, d) => ({ d, extras: vagasRestantes(state, d, c.extras).reduce((a, b) => a + b, 0) }))
    .filter((x) => x.extras > 0);
  if (dias.length === 0) return [];
  const totalExtras = dias.reduce((a, x) => a + x.extras, 0);
  const maiores = [...dias].sort((a, b) => b.extras - a.extras).slice(0, 3).map((x) => `${rotuloDia(state, x.d)} (${x.extras})`).join(", ");
  return [`${dias.length} dia(s) com cobertura abaixo da meta; ${totalExtras} vaga(s) de extra sem alocação no mês. Maiores: ${maiores}.`];
}

export function validar(state: EscalaState): Array<{ nome: string; alertas: string }> {
  const out: Array<{ nome: string; alertas: string }> = [];
  for (const s of state.staff) {
    const alertas: string[] = [];
    const escalaMes = s.schedule.slice(0, diasNoMes(state.start));
    if (s.regime !== "12x36") {
      for (const {inicio,fim} of semanasCalendario(state.start)) {
        if (fim-inicio<7) continue;
        const semana=s.schedule.slice(inicio,fim);
        if (semana.every(v=>v==="—")) continue;
        const folgas=semana.filter(v=>v==="F").length;
        if (folgas<2) alertas.push(rotuloDia(state,inicio)+" a "+rotuloDia(state,fim-1)+" com "+folgas+" folga(s) (mínimo 2)");
      }
      let run = 0;
      for (const v of escalaMes) { run = v === "T" ? run + 1 : 0; if (run > 6) { alertas.push("mais de 6 dias seguidos"); break; } }
    }
    const domingosAplicaveis = escalaMes.filter((v, d) => v !== "—" && domingo(state, d));
    if (s.regime !== "12x36" && domingosAplicaveis.length > 0 && !domingosAplicaveis.includes("F")) alertas.push("sem domingo de folga no mês");
    out.push({ nome: s.name || "Sem nome", alertas: alertas.join("; ") || "OK" });
  }
  for (const pair of state.criticalPairs) {
    for (let d = 0; d < state.days.length; d += 1) {
      const presentes = pair.filter((prefix) => state.staff.some((s) => s.name.startsWith(prefix) && s.schedule[d] === "T"));
      if (presentes.length === pair.length) out.push({ nome: `${pair.join(" / ")} em ${rotuloDia(state, d)}`, alertas: "funções críticas juntas no mesmo dia" });
    }
  }
  return out;
}

export function tipoTarifa(state: EscalaState, d: number): "weekday" | "weekend" | "holiday" {
  if (state.holidays[chaveData(state, d)]) return "holiday";
  return [0, 6].includes(dataDe(state.start, d).getDay()) ? "weekend" : "weekday";
}
export function valorTarifa(state: EscalaState, d: number): number {
  return Number(state.rates[tipoTarifa(state, d)] ?? state.cost ?? 0);
}
export function servicoExtra(state:EscalaState,d:number,g:number,p?:EscalaExtra):ServicoExtra {
  const {JANELAS,GRUPOS}=catalogoEscala(state);
  const [entrada,saida]=JANELAS[g]!.split("–");
  return p?.servicos?.[chaveData(state,d)] ?? {local:GRUPOS[g]!,entrada:entrada!,saida:saida!,valor:valorTarifa(state,d)};
}
export function custoDiaExtras(state:EscalaState,d:number,necessidade:number[]) {
  const abertas=necessidade.slice();
  let centavos=0;
  for(const p of state.extraPeople ?? []){
    const g=p.bookings?.[chaveData(state,d)];
    if(g===undefined || abertas[g]===undefined)continue;
    abertas[g]=Math.max(0,abertas[g]!-1);
    centavos+=Math.round(servicoExtra(state,d,g,p).valor*100);
  }
  return (centavos+abertas.reduce((a,b)=>a+b,0)*Math.round(valorTarifa(state,d)*100))/100;
}
export function substituirExtra(c:EscalaState,data:string,i:number,j:number){
  const antigo=c.extraPeople[i],novo=c.extraPeople[j];
  const grupo=antigo?.bookings?.[data];
  if(!antigo||!novo||grupo===undefined||novo.bookings?.[data]!==undefined)return;
  (novo.bookings??={})[data]=grupo;
  const servico=antigo.servicos?.[data];
  if(servico)(novo.servicos??={})[data]=servico;
  else delete novo.servicos?.[data];
  delete antigo.bookings?.[data];
  delete antigo.servicos?.[data];
}
export function balancoExtras(state:EscalaState, hoje:string, grupos?:Set<number>){
  const vazio=()=>({feitos:0,real:0,agendados:0,contratado:0,abertos:0,estimado:0,pendentes:0,conferir:0,semRegistro:0,futuros:0,restante:0,total:0,projecao:0});
  const mes=vazio();
  const dias=contar(state).slice(0,diasNoMes(state.start)).map(({extras},d)=>{
    const r=vazio(), data=chaveData(state,d), passado=data<hoje;
    const livres=extras.slice();
    for(const p of state.extraPeople){
      const g=p.bookings?.[data];
      if(g===undefined || livres[g]===undefined || (grupos&&!grupos.has(g)))continue;
      livres[g]=Math.max(0,livres[g]!-1);
      const serv=servicoExtra(state,d,g,p);
      const valor=Math.round(serv.valor*100);
      if(serv.realizado===true && data<=hoje){r.feitos++;r.real+=valor;}
      else if(passado){r.pendentes++;r.conferir+=valor;}
      else {r.agendados++;r.contratado+=valor;}
    }
    const vagas=livres.reduce((n,v,g)=>n+(!grupos||grupos.has(g)?v:0),0);
    if(passado)r.semRegistro=vagas;
    else {r.abertos=vagas;r.estimado=vagas*Math.round(valorTarifa(state,d)*100);}
    r.futuros=r.agendados+r.abertos;
    r.restante=r.contratado+r.estimado;
    r.total=r.feitos+r.futuros;
    r.projecao=r.real+r.restante;
    for(const chave of Object.keys(r) as (keyof typeof r)[])mes[chave]+=r[chave];
    return r;
  });
  return {dias,mes};
}

export function custoExtras(state: EscalaState): number {
  const c = contar(state);
  return c.reduce((total, item, d) => total + custoDiaExtras(state,d,item.extras), 0);
}

export function paraCsv(state: EscalaState): string {
  const {dias}=balancoExtras(state,new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date()));
  function linhaExtra(titulo:string,key:keyof typeof dias[number],dinheiro=false){
    return [titulo,...Array(9).fill(""),...state.days.map((_,d)=>dias[d]?(dinheiro?(dias[d]![key]/100).toFixed(2).replace(".",","):String(dias[d]![key])):"")];
  }
  const c = contar(state);
  const rows: string[][] = [
    ["Nome", "Cargo", "Setor", "Turno", "Regime", "Entrada", "Intervalo início", "Intervalo fim", "Saída", ...state.days.map((_, d) => rotuloDia(state, d))],
    ...state.staff.map((s) => [s.name, s.role, s.sector, s.shift, s.modeloRegime||s.regime, s.start, s.breakStart, s.breakEnd, s.end, ...s.schedule]),
    ["Extras", ...Array(9).fill(""), ...c.map((x) => String(x.totalExtras))],
    linhaExtra("Extras realizados","feitos"),linhaExtra("Custo realizado","real",true),
    linhaExtra("Passados a confirmar","pendentes"),linhaExtra("Valor a confirmar","conferir",true),
    linhaExtra("Vagas passadas sem registro","semRegistro"),
    linhaExtra("Agendados","agendados"),linhaExtra("Custo agendado","contratado",true),
    linhaExtra("Vagas em aberto","abertos"),linhaExtra("Custo em aberto","estimado",true),
    linhaExtra("Extras a realizar","futuros"),linhaExtra("Custo a realizar","restante",true),
    linhaExtra("Projeção do mês por dia","projecao",true),
  ];
  return "\uFEFF" + rows.map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";")).join("\r\n");
}

export const setoresCobertura = ["Cozinha", "Salão", "Confeitaria", "Quiosque"];
export function horaCobertura(t:number) {
  return String(Math.floor(t/60)).padStart(2,"0")+":"+String(t%60).padStart(2,"0");
}

export type PessoaCobertura = {
  nome: string; setor: string; cargo: string; turno: string; extra: boolean;
  inicio: number; fim: number; pausa: number; volta: number;
  /** Índice no cadastro de colaboradores (quando extra=false). */
  staffIndex?: number;
  /** Índice no banco de extras (quando extra=true). */
  extraIndex?: number;
};

export function cobertura(state: EscalaState, d: number) {
  const {lista,JANELAS,GRUPOS,setoresCobertura}=catalogoEscala(state);
  const dia = state.days[d]!;
  const data = chaveData(state,d);
  const equipe: PessoaCobertura[] = state.staff
    .map((p, staffIndex) => ({ p, staffIndex }))
    .filter(({ p }) => p.schedule[d] === "T")
    .map(({ p, staffIndex }) => {
      const horario = horarioStaffNoDia(state, p, d);
      return {
        nome: p.name, setor: p.sector, cargo: p.role, turno: p.shift, extra: false, staffIndex,
        inicio: minutos(horario.start), fim: minutos(horario.end),
        pausa: minutos(horario.breakStart), volta: minutos(horario.breakEnd),
      };
    });
  for (const [extraIndex, p] of (state.extraPeople ?? []).entries()) {
    const g = p.bookings?.[data];
    if (g === undefined || !GRUPOS[g] || !p.name.trim()) continue;
    const servico = servicoExtra(state, d, g, p);
    equipe.push({
      nome: p.name, setor: lista[g]!.setor, cargo: p.role, turno: GRUPOS[g]!, extra: true, extraIndex,
      inicio: minutos(servico.entrada), fim: minutos(servico.saida), pausa: NaN, volta: NaN,
    });
  }
  const sugestoes=metasDoDia(dia.morning,dia.pax,state.matrix,state.minimums,state.gruposEscala);
  const grupos=GRUPOS.map((nome,g)=>{
    const [a,b]=JANELAS[g]!.split("–");
    return {nome,g,setor:lista[g]!.setor,inicio:minutos(a!),fim:minutos(b!),
      meta:dia.targets[g]??0,sugestao:sugestoes[g]!,pax:lista[g]!.manha?dia.morning:dia.pax};
  });
  const eventos=[...equipe.flatMap(p=>[p.inicio,p.fim,p.pausa,p.volta]),...grupos.flatMap(g=>[g.inicio,g.fim])];
  return Array.from({length:40},(_,i)=>{
    const t=240+i*30;
    const cortes=[t,...Array.from(new Set(eventos.filter(x=>x>t && x<t+30))).sort((a,b)=>a-b)];
    const detalhes=setoresCobertura.map(setor=>{
      const pessoas=equipe.filter(p=>p.setor===setor && p.inicio<t+30 && p.fim>t);
      const turnos=grupos.filter(g=>g.setor===setor && g.inicio<t+30 && g.fim>t);
      const faixas=cortes.map((x,j)=>{
        const presentes=pessoas.filter(p=>x>=p.inicio && x<p.fim && !(x>=p.pausa && x<p.volta));
        const ativos=turnos.filter(g=>x>=g.inicio && x<g.fim);
        return {de:x,ate:cortes[j+1]??t+30,presentes,
          meta:ativos.length?ativos.reduce((s,g)=>s+g.meta,0):null};
      });
      return {setor,pessoas,turnos,faixas};
    });
    return {hora:horaCobertura(t),fim:horaCobertura(t+30),detalhes,
      setores:detalhes.map(s=>s.faixas[0]!.presentes.length)};
  });
}
export type ChoqueFolga = { dia:number; a:number; b:number };
export function conflitosFolga(s:EscalaState) {
  const indices=new Map<string,number>();
  s.staff.forEach((p,i)=>indices.set(p.name,indices.has(p.name)?-1:i));
  const conflitos:ChoqueFolga[]=[];
  const total=diasNoMes(s.start);
  for(const par of s.offPairs??[]){
    const a=indices.get(par[0]??"")??-1,b=indices.get(par[1]??"")??-1;
    if(a<0||b<0||a===b)continue;
    for(let dia=0;dia<total;dia++)
      if(s.staff[a]!.schedule[dia]==="F" && s.staff[b]!.schedule[dia]==="F")conflitos.push({dia,a,b});
  }
  return conflitos.sort((x,y)=>x.dia-y.dia);
}

export function propostasFolga(real:EscalaState, base:EscalaState, conflito:ChoqueFolga, hoje:string, pedido?:number){
  const {a,b,dia}=conflito;
  const {inicio,fim}=semanaDe(base.start,dia);
  const total=diasNoMes(base.start);
  if(chaveData(base,dia)<hoje)return [];
  const antes=contar(real);
  const opcoes:{i:number;destino:number;extras:number;custo:number;resolvidos:number}[]=[];
  for(const i of [a,b]){
    const p=base.staff[i]!;
    if(p.regime==="12x36"||p.schedule[dia]!=="F")continue;
    if(pedido!==undefined && i!==pedido && base.staff.some((q,j)=>j!==i && j!==pedido && q.schedule[dia]==="F" &&
      base.offPairs?.some(par=>par.includes(q.name)&&par.includes(base.staff[pedido]!.name))))continue;
    const resolvidos=conflitosFolga(base).filter(c=>c.dia===dia&&(c.a===i||c.b===i)).length;
    for(let destino=inicio;destino<fim;destino++){
      if(p.schedule[destino]!=="T" || chaveData(base,destino)<hoje || impedimento(base,p.name,destino))continue;
      const schedule=p.schedule.slice();
      schedule[dia]="T";schedule[destino]="F";
      if(domingo(base,dia)&&!schedule.slice(0,total).some((v,d)=>v==="F"&&domingo(base,d)))continue;
      const sim={...base,staff:base.staff.map((q,j)=>j===i?{...p,schedule}:q)};
      const depois=contar(sim);
      if(!depois[destino]!.total)continue;
      let extras=0,custo=0;
      for(const d of [dia,destino]){
        const pendentes=(grupo:number[])=>{
          const vagas=grupo.slice();
          for(const pessoa of real.extraPeople){
            const g=pessoa.bookings?.[chaveData(real,d)];
            if(g!==undefined&&vagas[g])vagas[g]=vagas[g]!-1;
          }
          return vagas.reduce((n,v)=>n+v,0);
        };
        extras+=pendentes(depois[d]!.extras)-pendentes(antes[d]!.extras);
        custo+=custoDiaExtras(real,d,depois[d]!.extras)-custoDiaExtras(real,d,antes[d]!.extras);
      }
      opcoes.push({i,destino,extras,custo:Math.round(custo*100)/100,resolvidos});
    }
  }
  return opcoes.sort((x,y)=>y.resolvidos-x.resolvidos||x.extras-y.extras||x.custo-y.custo||Math.abs(x.destino-dia)-Math.abs(y.destino-dia));
}

/** Minutos-pessoa descobertos, sem compensar faltas entre setores. */
function lacunasEquipe(s:EscalaState,d:number){
  const {setoresCobertura}=catalogoEscala(s);
  const porSetor=setoresCobertura.map(()=>0);
  for(const linha of cobertura(s,d)){
    linha.detalhes.forEach((det,i)=>{
      for(const f of det.faixas)porSetor[i]!+=Math.max(0,(f.meta??0)-f.presentes.length)*(f.ate-f.de);
    });
  }
  return porSetor;
}

export function comporEquipe(original:EscalaState,d:number,hoje:string,usarFixos:boolean,hora:string,limiteSeguidos=6){
  const {GRUPOS,JANELAS,setoresCobertura}=catalogoEscala(original);
  const estado=JSON.parse(JSON.stringify(original)) as EscalaState;
  const data=chaveData(estado,d);
  const dia=estado.days[d]!;
  const antes=lacunasEquipe(estado,d);
  const sugestao=metasDoDia(dia.morning,dia.pax,estado.matrix,estado.minimums,estado.gruposEscala);
  const divergentes=GRUPOS.flatMap((nome,g)=>dia.targets[g]!==sugestao[g]?[nome+" "+dia.targets[g]+" (matriz "+sugestao[g]+")"]:[]);
  const acoes:Array<{nome:string;grupo:number;motivo:string;valor:number;tipo?:"folga"|"extra"}>=[];
  const chave=(s:string)=>s.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\s+/g," ");
  const fixos=new Set(estado.staff.map(p=>chave(p.name)));
  const reservados=estado.extraPeople.filter(p=>p.bookings?.[data]!==undefined);
  const faltas=contar(estado)[d]!.extras.map((n,g)=>Math.max(0,Math.floor(n)-reservados.filter(p=>p.bookings?.[data]===g).length));
  const iniciais=faltas.slice();
  const {inicio,fim:limite}=semanaDe(estado.start,d);
  const anteriores=new Set(problemasEscala(estado));
  const avisosAntes=new Set(validar(estado).map(a=>a.nome+"|"+a.alertas));
  // Só troca uma folga por outro dia com excedente no mesmo grupo.
  if(usarFixos && data>hoje && !domingo(estado,d)){
    for(const p of estado.staff){
      const g=grupoIndice(p,estado);
      if(g<0 || !faltas[g] || p.schedule[d]!=="F" || !p.regime.startsWith("5x2") ||
        p.schedule.includes("—") || p.schedule.includes("FT") || reservados.some(e=>chave(e.name)===chave(p.name)))continue;
      const setor=setoresCobertura.indexOf(p.sector);
      const atual=lacunasEquipe(estado,d)[setor]!;
      if(!atual)continue;
      const contagem=contar(estado);
      for(let j=inicio;j<limite;j++){
        if(p.schedule[j]!=="T" || domingo(estado,j) || chaveData(estado,j)<=hoje ||
          impedimento(estado,p.name,j) || contagem[j]!.ativos[g]!<=estado.days[j]!.targets[g]!)continue;
        const origem=lacunasEquipe(estado,j)[setor]!;
        p.schedule[d]="T";p.schedule[j]="F";
        let seguidos=0;
        const excesso=p.schedule.slice(0,diasNoMes(estado.start)).some(v=>(seguidos=v==="T"?seguidos+1:0)>limiteSeguidos);
        if(!excesso && !validar(estado).some(a=>!avisosAntes.has(a.nome+"|"+a.alertas)) && !problemasEscala(estado).some(t=>!anteriores.has(t)) &&
           lacunasEquipe(estado,j)[setor]===origem && lacunasEquipe(estado,d)[setor]!<atual){
          faltas[g]=faltas[g]!-1;
          acoes.push({nome:p.name+" · "+p.role,grupo:g,valor:0,motivo:p.start+"–"+p.end+" · Trabalhar em "+rotuloDia(estado,d)+" e folgar em "+rotuloDia(estado,j)+". Há excedente no turno de origem.",tipo:"folga"});
          break;
        }
        p.schedule[d]="F";p.schedule[j]="T";
      }
    }
  }
  const disponiveis=estado.extraPeople.filter(p=>data>=hoje && chave(p.name) && p.role.trim() &&
    !fixos.has(chave(p.name)) && p.bookings?.[data]===undefined && !p.servicos?.[data] &&
    p.days.includes(diaDaSemana(estado,d)) && !estado.extraPeople.some(q=>q!==p &&
      (chave(p.name)===chave(q.name) || (p.phone?.replace(/\D/g,"") && p.phone.replace(/\D/g,"")===q.phone?.replace(/\D/g,"")))));
  const carga=(p:EscalaExtra)=>Object.keys(p.bookings??{}).filter(k=>k.slice(0,7)===data.slice(0,7)).length;
  disponiveis.sort((a,b)=>carga(a)-carga(b)||gruposExtra(a).length-gruposExtra(b).length||a.name.localeCompare(b.name,"pt-BR"));
  const opcoes=GRUPOS.map((_,g)=>disponiveis.filter(p=>gruposExtra(p).includes(g) && (data>hoje || JANELAS[g]!.slice(0,5)>hora)));
  // Caminho aumentante: desloca um candidato polivalente para cobrir mais vagas.
  const atribuicoes=new Map<EscalaExtra,number>();
  function preencher(g:number,vistos:Set<EscalaExtra>):boolean{
    const lista=opcoes[g]!;
    const livre=lista.find(p=>!atribuicoes.has(p));
    if(livre){atribuicoes.set(livre,g);return true;}
    for(const p of lista){
      if(vistos.has(p))continue;
      vistos.add(p);
      const outro=atribuicoes.get(p)!;
      if(outro!==g && preencher(outro,vistos)){atribuicoes.set(p,g);return true;}
    }
    return false;
  }
  const ordem=GRUPOS.map((_,g)=>g).sort((a,b)=>opcoes[a]!.length-opcoes[b]!.length);
  for(const g of ordem)for(let n=0;n<faltas[g]!;n++)if(!preencher(g,new Set()))break;
  for(const [p,g] of atribuicoes){
    const historico=carga(p);
    (p.bookings??={})[data]=g;
    faltas[g]=faltas[g]!-1;
    acoes.push({nome:p.name+" · "+p.role,grupo:g,valor:servicoExtra(estado,d,g,p).valor,
      motivo:JANELAS[g]+" · Extra disponível no dia da semana e habilitado para o turno. Alocações no mês antes desta sugestão: "+historico+".", tipo:"extra"});
  }
  return {estado,acoes,antes,depois:lacunasEquipe(estado,d),iniciais,faltas,divergentes};
}

/* ── Composição inteligente: cenários, risco e comparativo por setor ───────── */

export type CenarioEquipeId = "economico" | "balanceado" | "reforcado";
export type RiscoEquipe = "baixo" | "medio" | "alto";
export type ResumoSetorCenario = {
  setor: string;
  necessarios: number;
  disponiveis: number;
  faltam: number;
  antes: number;
  depois: number;
};
export type CenarioEquipe = {
  id: CenarioEquipeId;
  nome: string;
  descricao: string;
  estado: EscalaState;
  acoes: Array<{ nome: string; grupo: number; motivo: string; valor: number; tipo?: "folga" | "extra" }>;
  antes: number[];
  depois: number[];
  iniciais: number[];
  faltas: number[];
  divergentes: string[];
  custoAdicional: number;
  custoExtras: number;
  descoberto: number;
  cobertura: number;
  risco: RiscoEquipe;
  setores: ResumoSetorCenario[];
};

/** Minutos-pessoa de demanda considerada nas metas do dia. */
export function demandaEquipe(state: EscalaState, d: number): number {
  let total = 0;
  for (const linha of cobertura(state, d)) {
    for (const det of linha.detalhes) {
      for (const faixa of det.faixas) {
        if (faixa.meta) total += faixa.meta * (faixa.ate - faixa.de);
      }
    }
  }
  return total;
}

/** Vagas ainda descobertas por grupo, descontando extras já alocados. */
function faltasRestantes(state: EscalaState, d: number): number[] {
  return vagasRestantes(state, d, contar(state)[d]!.extras);
}

function vagasRestantes(state: EscalaState, d: number, base: number[]): number[] {
  const {GRUPOS}=catalogoEscala(state);
  const data = chaveData(state, d);
  const alocados = GRUPOS.map((_, g) => (state.extraPeople ?? []).filter((p) => p.bookings?.[data] === g).length);
  return base.map((n, g) => Math.max(0, n - (alocados[g] ?? 0)));
}

function divergenciasMeta(state: EscalaState, d: number): string[] {
  const {GRUPOS}=catalogoEscala(state);
  const dia = state.days[d]!;
  const sugestao = metasDoDia(dia.morning, dia.pax, state.matrix, state.minimums,state.gruposEscala);
  return GRUPOS.flatMap((nome, g) => dia.targets[g] !== sugestao[g] ? [nome + " " + dia.targets[g] + " (matriz " + sugestao[g] + ")"] : []);
}

function resumoSetores(state: EscalaState, d: number, faltas: number[], antes: number[], depois: number[]): ResumoSetorCenario[] {
  const {GRUPOS,lista,setoresCobertura}=catalogoEscala(state);
  const base = contar(state)[d]!;
  const data = chaveData(state, d);
  return setoresCobertura.map((setor, i) => {
    const grupos = GRUPOS.map((_, g) => g).filter((g) => lista[g]!.setor === setor);
    const necessarios = grupos.reduce((n, g) => n + (state.days[d]!.targets[g] ?? 0), 0);
    const fixos = grupos.reduce((n, g) => n + base.ativos[g]!, 0);
    const extras = grupos.reduce((n, g) => n + (state.extraPeople ?? []).filter((p) => p.bookings?.[data] === g).length, 0);
    return {
      setor,
      necessarios,
      disponiveis: fixos + extras,
      faltam: grupos.reduce((n, g) => n + (faltas[g] ?? 0), 0),
      antes: antes[i] ?? 0,
      depois: depois[i] ?? 0,
    };
  });
}

function classificarRisco(depois: number[], cobertura: number): RiscoEquipe {
  const total = depois.reduce((a, b) => a + b, 0);
  if (total <= 0) return cobertura >= 99.5 ? "baixo" : "medio";
  const criticos = (depois[0] ?? 0) > 0 || (depois[2] ?? 0) > 0; // Cozinha e Confeitaria
  if (criticos || cobertura < 90) return "alto";
  return "medio";
}

function montarCenario(id: CenarioEquipeId, nome: string, descricao: string, plano: ReturnType<typeof comporEquipe>, d: number): CenarioEquipe {
  const demanda = Math.max(0, demandaEquipe(plano.estado, d));
  const descoberto = plano.depois.reduce((a, b) => a + b, 0);
  const cobertura = demanda > 0 ? Math.max(0, Math.min(100, 100 * (1 - descoberto / demanda))) : 100;
  return {
    id,
    nome,
    descricao,
    estado: plano.estado,
    acoes: plano.acoes,
    antes: plano.antes,
    depois: plano.depois,
    iniciais: plano.iniciais,
    faltas: plano.faltas,
    divergentes: plano.divergentes,
    custoAdicional: Math.round(plano.acoes.reduce((n, a) => n + a.valor, 0) * 100) / 100,
    custoExtras: custoDiaExtras(plano.estado, d, contar(plano.estado)[d]!.extras),
    descoberto,
    cobertura,
    risco: classificarRisco(plano.depois, cobertura),
    setores: resumoSetores(plano.estado, d, plano.faltas, plano.antes, plano.depois),
  };
}

function comporEquipeReforcada(original: EscalaState, d: number, hoje: string, usarFixos: boolean, hora: string) {
  const base = JSON.parse(JSON.stringify(original)) as EscalaState;
  const alvosOriginais = [...base.days[d]!.targets];
  // Um profissional adicional por turno com demanda, quando houver extra habilitado.
  base.days[d]!.targets = alvosOriginais.map((t) => t > 0 ? t + 1 : t);
  const plano = comporEquipe(base, d, hoje, usarFixos, hora);
  plano.estado.days[d]!.targets = alvosOriginais;
  return {
    ...plano,
    antes: lacunasEquipe(original, d),
    depois: lacunasEquipe(plano.estado, d),
    faltas: faltasRestantes(plano.estado, d),
    iniciais: faltasRestantes(original, d),
    divergentes: divergenciasMeta(original, d),
  };
}

/** Clona o dia e recalcula as metas para uma ocupação simulada, sem alterar o rascunho. */
export function simularOcupacaoEquipe(original: EscalaState, d: number, pax: number): EscalaState {
  const estado = JSON.parse(JSON.stringify(original)) as EscalaState;
  const dia = estado.days[d]!;
  const novoPax = Math.max(0, Math.floor(Number(pax) || 0));
  const novoMorning = dia.pax > 0
    ? Math.max(0, Math.round(novoPax * dia.morning / dia.pax))
    : novoPax;
  dia.pax = novoPax;
  dia.morning = novoMorning;
  dia.targets = metasDoDia(dia.morning, dia.pax, estado.matrix, estado.minimums,estado.gruposEscala);
  return estado;
}

/**
 * Gera três alternativas válidas usando o mesmo motor determinístico:
 * econômica (custo mínimo), balanceada (limite de dias seguidos mais rígido)
 * e reforçada (um adicional por turno com demanda). O motor nunca compensa
 * falta de um setor com sobra de outro.
 */
export function comporCenariosEquipe(original: EscalaState, d: number, hoje: string, usarFixos: boolean, hora: string): CenarioEquipe[] {
  const economico = comporEquipe(original, d, hoje, usarFixos, hora, 6);
  const balanceado = comporEquipe(original, d, hoje, usarFixos, hora, 5);
  const reforcado = comporEquipeReforcada(original, d, hoje, usarFixos, hora);
  return [
    montarCenario("economico", "Econômico", "Prioriza trocas de folga e cobre as metas com o menor custo adicional.", economico, d),
    montarCenario("balanceado", "Balanceado", "Mantém a cobertura com limite mais rígido de dias consecutivos, preservando o descanso.", balanceado, d),
    montarCenario("reforcado", "Reforçado", "Cobre as metas e acrescenta um profissional por turno com demanda, ampliando a margem de atendimento.", reforcado, d),
  ];
}

/** Simulação coletiva. Preserva a escala original e não troca uma folga já concedida. */
export function planejarFolgas(base: EscalaState, hoje: string, permitirExtras = false, limitarSequencias = false) {
  const {GRUPOS}=catalogoEscala(base);
  const estado = { ...base, staff: base.staff.map(p => ({ ...p, schedule: p.schedule.slice() })) };
  const dias = Array.from({ length: diasNoMes(base.start) }, (_, d) => d);
  const domingos = dias.filter(d => domingo(base, d));
  const semanas = semanasCalendario(base.start).filter(s => s.fim - s.inicio === 7);
  const ativos = contar(base).map(c => c.ativos.slice());
  const semMeta = dias.filter(d => !base.days[d]!.targets.some(n => n > 0));
  const metas = base.days.map((dia,d) => semMeta.includes(d)
    ? metasDoDia(dia.morning,dia.pax,base.matrix,base.minimums,base.gruposEscala) : dia.targets);
  const margem = ativos.map((linha,d) => linha.map((n,g) =>
    n + (base.extraPeople ?? []).filter(p => p.bookings?.[chaveData(base,d)] === g).length
      - Number(metas[d]![g] ?? 0)));
  const vagas = () => dias.reduce((total,d)=>total+margem[d]!.reduce((a,n)=>a+Math.max(0,-n),0),0);
  const antes = vagas();
  const mudancas: {i:number; dia:number; grupo:string; extra:boolean; motivo:string}[] = [];
  const bloqueios:string[] = [];
  const ordem = estado.staff.map((p,i) => ({p,i,g:grupoIndice(p,base)}))
    .filter(({p}) => p.regime === "5x2 integral" || p.regime === "5x2 parcial");
  const elegivel = (p:EscalaStaff, g:number, d:number) =>
    g >= 0 && chaveData(base,d) > hoje && p.schedule[d] === "T" &&
    !p.overrides?.[chaveData(base,d)] && !impedimento(estado,p.name,d) &&
    ativos[d]![g]! > 1 && (permitirExtras || margem[d]![g]! > 0);
  const precisaDomingo = (p:EscalaStaff) => domingos.some(d => p.schedule[d] !== "—") &&
    !domingos.some(d => p.schedule[d] === "F");
  const falta = (p:EscalaStaff, inicio:number) =>
    Math.max(0, 2 - p.schedule.slice(inicio,inicio+7).filter(v=>v==="F").length);
  function resolver(intervalo:number[], motivo:string, mensal=false, individual?:number) {
    // Primeiro atende quem tem menos opções. Cada escolha atualiza a capacidade seguinte.
    const fila = ordem.filter(({p,i}) => individual!==undefined ? i===individual : mensal ? precisaDomingo(p) :
      intervalo.some(d=>p.schedule[d]!=="—") && falta(p,intervalo[0]!)>0);
    while (fila.length) {
      const escolhas = fila.map(({p,g},j) => ({
        j, opcoes: intervalo.filter(d=>elegivel(p,g,d)),
        deficit: mensal || individual!==undefined ? 1 : falta(p,intervalo[0]!)
      })).sort((a,b)=>(a.opcoes.length-a.deficit)-(b.opcoes.length-b.deficit));
      const {j,opcoes,deficit} = escolhas[0]!;
      const {p,g,i} = fila[j]!;
      if (!opcoes.length) {
        const turnos = intervalo.filter(d=>p.schedule[d]==="T" && chaveData(base,d)>hoje);
        const livres = turnos.filter(d=>!p.overrides?.[chaveData(base,d)] && !impedimento(estado,p.name,d));
        const causa = g<0 ? "revise setor e turno" : !turnos.length ? "sem dia futuro de trabalho" :
          !livres.length ? "há horários ajustados ou restrições de pares" :
          livres.some(d=>ativos[d]![g]!>1) ? "requer reforço para manter a meta" : "é preciso cobrir o último posto do turno";
        bloqueios.push(p.name+" · "+motivo+" · "+causa);
        fila.splice(j,1);
        continue;
      }
      const prioridade = (d:number) => {
        const saldo = margem[d]![g]!;
        const conjunta = mensal && semanas.some(s=>s.inicio===d && falta(p,d)>0);
        let sequencia=0, maiorLado=0;
        for(const delta of [-1,1]){
          let lado=0;
          for(let k=d+delta;k>=0 && k<dias.length && p.schedule[k]==="T";k+=delta) lado++;
          sequencia+=lado;
          maiorLado=Math.max(maiorLado,lado);
        }
        return [Number(!conjunta), Number(saldo<=0), saldo<=0?valorTarifa(base,d):0,
          Number(sequencia<6), Math.max(0,maiorLado-6), -saldo, -sequencia, base.days[d]!.pax, d];
      };
      const dia = opcoes.map(d=>({d,nota:prioridade(d)})).sort((a,b)=>{
        for(let k=0;k<a.nota.length;k++) if(a.nota[k]!==b.nota[k]) return a.nota[k]!-b.nota[k]!;
        return 0;
      })[0]!.d;
      mudancas.push({i,dia,grupo:GRUPOS[g]!,extra:margem[dia]![g]!<=0,motivo});
      p.schedule[dia]="F";
      ativos[dia]![g] = ativos[dia]![g]! - 1;
      margem[dia]![g] = margem[dia]![g]! - 1;
      if(deficit===1) fila.splice(j,1);
    }
  }
  resolver(domingos,"domingo mensal",true);
  for(const {inicio,fim} of semanas) resolver(dias.slice(inicio,fim),rotuloDia(base,inicio)+" a "+rotuloDia(base,fim-1));
  const longas = () => ordem.filter(({p})=>dias.some(d=>d>=6 && p.schedule.slice(d-6,d+1).every(v=>v==="T"))).length;
  const antesSequencias = longas();
  if (limitarSequencias) {
    for (const {p,i} of ordem) {
      let inicio=0;
      for (const d of dias) {
        if (p.schedule[d]!=="T") inicio=d+1;
        if (d-inicio<6) continue;
        const n=mudancas.length;
        resolver(dias.slice(inicio,d+1),"evitar 7 dias seguidos",false,i);
        inicio=mudancas.length>n ? mudancas[n]!.dia+1 : inicio+1;
      }
    }
  }
  return {estado,mudancas,bloqueios,antesSequencias,sequencias:longas(),restantes:problemasEscala(estado),antes,depois:vagas(),semMeta:semMeta.length};
}
