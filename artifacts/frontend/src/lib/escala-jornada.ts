import {
  catalogoEscala,
  chaveData,
  cobertura,
  diasNoMes,
  horaCobertura,
  horarioStaffNoDia,
  minutos,
  type EscalaState,
} from "./escala-ab";

const PASSO_MINUTOS = 10;
const MINUTOS_DIA = 24 * 60;
const SLOTS = MINUTOS_DIA / PASSO_MINUTOS;
const MAX_FIM_MINUTOS = MINUTOS_DIA - 1;
const LIMITE_DESLOCAMENTO_PADRAO = 180;
const MAX_ITERACOES_PADRAO = 80;
const PESO_SEM_COBERTURA = 50;
const PESO_SIMULTANEIDADE = 1;

const DELTAS_TURNO = [-180, -150, -120, -90, -60, -30, 30, 60, 90, 120, 150, 180];
const DELTAS_INTERVALO = [-120, -90, -60, -30, 30, 60, 90, 120];

/** Horário de abertura/fechamento de cada setor, considerando todos os seus turnos. */
function janelasSetor(estado:EscalaState){
  const {GRUPOS,JANELAS,setoresCobertura,lista}=catalogoEscala(estado);
  return setoresCobertura.map((setor) => {
  let inicio = Infinity;
  let fim = -Infinity;
  GRUPOS.forEach((nome, g) => {
    if (lista[g]!.setor !== setor) return;
    const [a, b] = (JANELAS[g] ?? "").split("–");
    const i = minutos(a ?? "");
    const f = minutos(b ?? "");
    if (!Number.isFinite(i) || !Number.isFinite(f)) return;
    inicio = Math.min(inicio, i);
    fim = Math.max(fim, f);
  });
  return {
    inicio: Number.isFinite(inicio) ? inicio : 0,
    fim: Number.isFinite(fim) ? fim : MAX_FIM_MINUTOS,
  };
});
}

export type HorarioEfetivo = { inicio: string; pausa: string; volta: string; fim: string };
export type MetricasJornada = {
  /** Minutos-pessoa sem cobertura. */
  falta: number;
  /** Soma de falta² por minuto: penaliza mais quem falta ao mesmo tempo. */
  faltaQuadratica: number;
  /** Maior quantidade de pessoas faltando simultaneamente em uma faixa. */
  picoFalta: number;
  /** Minutos-pessoa acima da demanda, apenas dentro das janelas ativas. */
  excesso: number;
  demanda: number;
  cobertura: number;
  porSetor: Array<{ setor: string; falta: number; faltaQuadratica: number; picoFalta: number; excesso: number; demanda: number; cobertura: number }>;
};
export type PicoDemanda = { hora: string; total: number };
export type AjusteJornada = {
  staffIndex: number;
  nome: string;
  setor: string;
  turno: string;
  de: HorarioEfetivo;
  para: HorarioEfetivo;
  mudancas: string[];
  minutosMovidos: number;
};
export type PropostaJornadaDia = {
  estado: EscalaState;
  d: number;
  data: string;
  ajustes: AjusteJornada[];
  antes: MetricasJornada;
  depois: MetricasJornada;
  pico: PicoDemanda | null;
  iteracoes: number;
};
export type PropostaJornada = {
  estado: EscalaState;
  dias: PropostaJornadaDia[];
  ajustesTotal: number;
  antes: MetricasJornada;
  depois: MetricasJornada;
};
export type OpcoesJornada = {
  maxIteracoes?: number;
  limiteDeslocamento?: number;
};

type HorarioMinutos = {
  start: number;
  end: number;
  breakStart: number;
  breakEnd: number;
  hasBreak: boolean;
  breakLen: number;
};
type Trabalhador = {
  staffIndex: number;
  nome: string;
  setor: string;
  setorIdx: number;
  turno: string;
  base: HorarioMinutos;
  atual: HorarioMinutos;
  presenca: Uint8Array;
};

function pontuacao(falta: number, faltaQuadratica: number, excesso: number) {
  return falta * PESO_SEM_COBERTURA + faltaQuadratica * PESO_SIMULTANEIDADE + excesso;
}

function mesmoHorario(a: HorarioMinutos, b: HorarioMinutos) {
  return a.start === b.start && a.end === b.end &&
    a.hasBreak === b.hasBreak &&
    (!a.hasBreak || (a.breakStart === b.breakStart && a.breakEnd === b.breakEnd));
}

function horarioDeMinutos(h: HorarioMinutos): HorarioEfetivo {
  return {
    inicio: horaCobertura(h.start),
    pausa: h.hasBreak ? horaCobertura(h.breakStart) : "",
    volta: h.hasBreak ? horaCobertura(h.breakEnd) : "",
    fim: horaCobertura(h.end),
  };
}

function movimento(h: HorarioMinutos, base: HorarioMinutos) {
  return Math.abs(h.start - base.start) + Math.abs(h.end - base.end) +
    (h.hasBreak ? Math.abs(h.breakStart - base.breakStart) + Math.abs(h.breakEnd - base.breakEnd) : 0);
}

function lerHorarioDe(horario: { start: string; end: string; breakStart: string; breakEnd: string }): HorarioMinutos | null {
  const start = minutos(horario.start);
  const end = minutos(horario.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;

  const bStart = horario.breakStart ? minutos(horario.breakStart) : NaN;
  const bEnd = horario.breakEnd ? minutos(horario.breakEnd) : NaN;
  const temInicioIntervalo = Number.isFinite(bStart);
  const temFimIntervalo = Number.isFinite(bEnd);
  if (!temInicioIntervalo && !temFimIntervalo) {
    return { start, end, breakStart: NaN, breakEnd: NaN, hasBreak: false, breakLen: 0 };
  }
  if (!temInicioIntervalo || !temFimIntervalo || bEnd <= bStart || bStart < start || bEnd > end) {
    return null;
  }
  return { start, end, breakStart: bStart, breakEnd: bEnd, hasBreak: true, breakLen: bEnd - bStart };
}

function lerHorarioMinutos(estado: EscalaState, staffIndex: number, d: number): HorarioMinutos | null {
  const staff = estado.staff[staffIndex];
  if (!staff) return null;
  return lerHorarioDe(horarioStaffNoDia(estado, staff, d));
}

function presencaDeHorario(h: HorarioMinutos): Uint8Array {
  const arr = new Uint8Array(SLOTS);
  for (let s = 0; s < SLOTS; s++) {
    const x = s * PASSO_MINUTOS;
    if (x < h.start || x >= h.end) continue;
    if (h.hasBreak && x >= h.breakStart && x < h.breakEnd) continue;
    arr[s] = 1;
  }
  return arr;
}

function construirDemanda(estado: EscalaState, d: number) {
  const {GRUPOS,JANELAS,setoresCobertura,lista}=catalogoEscala(estado);
  const demanda = setoresCobertura.map(() => new Int32Array(SLOTS));
  const ativo = setoresCobertura.map(() => new Uint8Array(SLOTS));
  GRUPOS.forEach((nome, g) => {
    const setorIdx = setoresCobertura.indexOf(lista[g]!.setor!);
    if (setorIdx < 0) return;
    const [a, b] = (JANELAS[g] ?? "").split("–");
    const inicio = minutos(a ?? "");
    const fim = minutos(b ?? "");
    if (!Number.isFinite(inicio) || !Number.isFinite(fim) || fim <= inicio) return;
    const meta = Math.max(0, estado.days[d]?.targets[g] ?? 0);
    const s0 = Math.max(0, Math.ceil(inicio / PASSO_MINUTOS));
    const s1 = Math.min(SLOTS, Math.ceil(fim / PASSO_MINUTOS));
    for (let s = s0; s < s1; s++) {
      demanda[setorIdx]![s] += meta;
    }
  });
  for (let setor = 0; setor < setoresCobertura.length; setor++) {
    const marcas = ativo[setor]!;
    const esperado = demanda[setor]!;
    for (let s = 0; s < SLOTS; s++) marcas[s] = esperado[s]! > 0 ? 1 : 0;
  }
  return { demanda, ativo };
}

function slotsAtivosDe(ativo: Uint8Array[]) {
  return ativo.map((marcas) => {
    const slots: number[] = [];
    for (let s = 0; s < SLOTS; s++) if (marcas[s]) slots.push(s);
    return slots;
  });
}

function metricasSetor(setorIdx: number, presenca: Int32Array[], demanda: Int32Array[], ativo: Uint8Array[]) {
  let falta = 0;
  let faltaQuadratica = 0;
  let picoFalta = 0;
  let excesso = 0;
  let demandaTotal = 0;
  for (let s = 0; s < SLOTS; s++) {
    if (!ativo[setorIdx]![s]) continue;
    const esperado = demanda[setorIdx]![s]!;
    const presente = presenca[setorIdx]![s]!;
    demandaTotal += esperado * PASSO_MINUTOS;
    const faltando = Math.max(0, esperado - presente);
    falta += faltando * PASSO_MINUTOS;
    faltaQuadratica += faltando * faltando * PASSO_MINUTOS;
    picoFalta = Math.max(picoFalta, faltando);
    excesso += Math.max(0, presente - esperado) * PASSO_MINUTOS;
  }
  return { falta, faltaQuadratica, picoFalta, excesso, demandaTotal };
}

function candidatosDoTurno(w: Trabalhador, limiteDeslocamento: number,JANELA_SETOR:ReturnType<typeof janelasSetor>): HorarioMinutos[] {
  const lista: HorarioMinutos[] = [];
  const atual = w.atual;
  const janela = JANELA_SETOR[w.setorIdx] ?? { inicio: 0, fim: MAX_FIM_MINUTOS };
  // O turno pode se mover dentro do funcionamento do setor. Se o horário-base
  // já estiver fora da janela, ele é preservado como limite (não piora).
  const inicioMinimo = Math.min(w.base.start, janela.inicio);
  const fimMaximo = Math.max(w.base.end, janela.fim);
  for (const delta of DELTAS_TURNO) {
    const start = atual.start + delta;
    const end = atual.end + delta;
    if (start < 0 || end > MAX_FIM_MINUTOS || end <= start) continue;
    if (start < inicioMinimo || end > fimMaximo) continue;
    if (Math.abs(start - w.base.start) > limiteDeslocamento || Math.abs(end - w.base.end) > limiteDeslocamento) continue;
    const candidato: HorarioMinutos = {
      ...atual,
      start,
      end,
      ...(atual.hasBreak ? { breakStart: atual.breakStart + delta, breakEnd: atual.breakEnd + delta } : {}),
    };
    if (candidato.hasBreak && (candidato.breakStart < candidato.start || candidato.breakEnd > candidato.end)) continue;
    lista.push(candidato);
  }
  if (atual.hasBreak) {
    for (const delta of DELTAS_INTERVALO) {
      const breakStart = atual.breakStart + delta;
      const breakEnd = atual.breakEnd + delta;
      if (breakStart < atual.start || breakEnd > atual.end) continue;
      lista.push({ ...atual, breakStart, breakEnd });
    }
  }
  return lista;
}

function avaliarCandidato(
  w: Trabalhador,
  candidato: HorarioMinutos,
  presenca: Int32Array[],
  demanda: Int32Array[],
  slotsAtivos: number[][],
) {
  const setor = w.setorIdx;
  const ativos = slotsAtivos[setor]!;
  const presencaSetor = presenca[setor]!;
  const demandaSetor = demanda[setor]!;
  let falta = 0;
  let faltaQuadratica = 0;
  let excesso = 0;
  for (const s of ativos) {
    const x = s * PASSO_MINUTOS;
    const outros = presencaSetor[s]! - (w.presenca[s] ? 1 : 0);
    const presente = x >= candidato.start && x < candidato.end &&
      !(candidato.hasBreak && x >= candidato.breakStart && x < candidato.breakEnd) ? 1 : 0;
    const total = outros + presente;
    const esperado = demandaSetor[s]!;
    const faltando = Math.max(0, esperado - total);
    falta += faltando * PASSO_MINUTOS;
    faltaQuadratica += faltando * faltando * PASSO_MINUTOS;
    excesso += Math.max(0, total - esperado) * PASSO_MINUTOS;
  }
  return { falta, faltaQuadratica, excesso };
}

/** Indicadores exatos de cobertura por faixa, na mesma base do gráfico. */
export function metricasJornada(estado: EscalaState, d: number): MetricasJornada {
  const porSetor = catalogoEscala(estado).setoresCobertura.map((setor) => ({ setor, falta: 0, faltaQuadratica: 0, picoFalta: 0, excesso: 0, demanda: 0, cobertura: 100 }));
  let falta = 0;
  let faltaQuadratica = 0;
  let picoFalta = 0;
  let excesso = 0;
  let demanda = 0;
  for (const linha of cobertura(estado, d)) {
    linha.detalhes.forEach((detalhe, i) => {
      for (const faixa of detalhe.faixas) {
        if (faixa.meta === null || faixa.meta <= 0) continue;
        const duracao = faixa.ate - faixa.de;
        const presentes = faixa.presentes.length;
        const faltando = Math.max(0, faixa.meta - presentes);
        const faltaFaixa = faltando * duracao;
        const faltaQuadraticaFaixa = faltando * faltando * duracao;
        const excessoFaixa = Math.max(0, presentes - faixa.meta) * duracao;
        const demandaFaixa = Math.max(0, faixa.meta) * duracao;
        falta += faltaFaixa;
        faltaQuadratica += faltaQuadraticaFaixa;
        picoFalta = Math.max(picoFalta, faltando);
        excesso += excessoFaixa;
        demanda += demandaFaixa;
        const setor = porSetor[i];
        if (setor) {
          setor.falta += faltaFaixa;
          setor.faltaQuadratica += faltaQuadraticaFaixa;
          setor.picoFalta = Math.max(setor.picoFalta, faltando);
          setor.excesso += excessoFaixa;
          setor.demanda += demandaFaixa;
        }
      }
    });
  }
  for (const setor of porSetor) {
    setor.cobertura = setor.demanda > 0 ? Math.max(0, Math.min(100, 100 * (setor.demanda - setor.falta) / setor.demanda)) : 100;
  }
  return {
    falta,
    faltaQuadratica,
    picoFalta,
    excesso,
    demanda,
    cobertura: demanda > 0 ? Math.max(0, Math.min(100, 100 * (demanda - falta) / demanda)) : 100,
    porSetor,
  };
}

function agregarMetricas(estado:EscalaState,lista: MetricasJornada[]): MetricasJornada {
  const porSetor = catalogoEscala(estado).setoresCobertura.map((setor) => ({ setor, falta: 0, faltaQuadratica: 0, picoFalta: 0, excesso: 0, demanda: 0, cobertura: 100 }));
  let falta = 0;
  let faltaQuadratica = 0;
  let picoFalta = 0;
  let excesso = 0;
  let demanda = 0;
  for (const metrica of lista) {
    falta += metrica.falta;
    faltaQuadratica += metrica.faltaQuadratica;
    picoFalta = Math.max(picoFalta, metrica.picoFalta);
    excesso += metrica.excesso;
    demanda += metrica.demanda;
    metrica.porSetor.forEach((setor, i) => {
      const alvo = porSetor[i];
      if (!alvo) return;
      alvo.falta += setor.falta;
      alvo.faltaQuadratica += setor.faltaQuadratica;
      alvo.picoFalta = Math.max(alvo.picoFalta, setor.picoFalta);
      alvo.excesso += setor.excesso;
      alvo.demanda += setor.demanda;
    });
  }
  for (const setor of porSetor) {
    setor.cobertura = setor.demanda > 0 ? Math.max(0, Math.min(100, 100 * (setor.demanda - setor.falta) / setor.demanda)) : 100;
  }
  return {
    falta,
    faltaQuadratica,
    picoFalta,
    excesso,
    demanda,
    cobertura: demanda > 0 ? Math.max(0, Math.min(100, 100 * (demanda - falta) / demanda)) : 100,
    porSetor,
  };
}

function picoDaDemanda(demanda: Int32Array[]): PicoDemanda | null {
  let totalPico = 0;
  let slotPico = -1;
  for (let s = 0; s < SLOTS; s++) {
    let total = 0;
    for (const setor of demanda) total += setor[s]!;
    if (total > totalPico) {
      totalPico = total;
      slotPico = s;
    }
  }
  return totalPico > 0 && slotPico >= 0 ? { hora: horaCobertura(slotPico * PASSO_MINUTOS), total: totalPico } : null;
}

function propostaVazia(estado: EscalaState, d: number, data: string, antes: MetricasJornada, pico: PicoDemanda | null): PropostaJornadaDia {
  return { estado, d, data, ajustes: [], antes, depois: antes, pico, iteracoes: 0 };
}

/** Ajusta entrada, intervalo e saída dos colaboradores que já trabalham no dia. */
export function otimizarJornadaDia(estadoOriginal: EscalaState, d: number, opcoes: OpcoesJornada = {}): PropostaJornadaDia {
  const data = chaveData(estadoOriginal, d);
  const antes = metricasJornada(estadoOriginal, d);
  const { demanda, ativo } = construirDemanda(estadoOriginal, d);
  const slotsAtivos = slotsAtivosDe(ativo);
  const pico = picoDaDemanda(demanda);
  const limiteDeslocamento = opcoes.limiteDeslocamento ?? LIMITE_DESLOCAMENTO_PADRAO;
  const maxIteracoes = opcoes.maxIteracoes ?? MAX_ITERACOES_PADRAO;

  const {setoresCobertura}=catalogoEscala(estadoOriginal);
  const JANELA_SETOR=janelasSetor(estadoOriginal);
  const presenca = setoresCobertura.map(() => new Int32Array(SLOTS));
  const trabalhadores: Trabalhador[] = [];
  for (let i = 0; i < estadoOriginal.staff.length; i++) {
    const staff = estadoOriginal.staff[i]!;
    if (staff.schedule[d] !== "T") continue;
    const setorIdx = setoresCobertura.indexOf(staff.sector);
    if (setorIdx < 0) continue;
    const base = lerHorarioMinutos(estadoOriginal, i, d);
    if (!base) continue;
    const p = presencaDeHorario(base);
    const linhaPresenca = presenca[setorIdx]!;
    for (let s = 0; s < SLOTS; s++) linhaPresenca[s] = linhaPresenca[s]! + p[s]!;
    trabalhadores.push({
      staffIndex: i, nome: staff.name, setor: staff.sector, setorIdx, turno: staff.shift,
      base, atual: { ...base }, presenca: p,
    });
  }

  let iteracoes = 0;
  while (iteracoes < maxIteracoes) {
    const setorFalta = new Array(setoresCobertura.length).fill(0) as number[];
    const setorFaltaQuadratica = new Array(setoresCobertura.length).fill(0) as number[];
    const setorExcesso = new Array(setoresCobertura.length).fill(0) as number[];
    for (let setor = 0; setor < setoresCobertura.length; setor++) {
      const metrica = metricasSetor(setor, presenca, demanda, ativo);
      setorFalta[setor] = metrica.falta;
      setorFaltaQuadratica[setor] = metrica.faltaQuadratica;
      setorExcesso[setor] = metrica.excesso;
    }
    const faltaTotal = setorFalta.reduce((a, b) => a + b, 0);
    const faltaQuadraticaTotal = setorFaltaQuadratica.reduce((a, b) => a + b, 0);
    const excessoTotal = setorExcesso.reduce((a, b) => a + b, 0);
    const pontuacaoAtual = pontuacao(faltaTotal, faltaQuadraticaTotal, excessoTotal);
    let melhor: { w: Trabalhador; candidato: HorarioMinutos; pontuacao: number; movimento: number } | null = null;

    for (const w of trabalhadores) {
      const candidatos = candidatosDoTurno(w, limiteDeslocamento,JANELA_SETOR);
      for (const candidato of candidatos) {
        if (mesmoHorario(candidato, w.atual)) continue;
        const metrica = avaliarCandidato(w, candidato, presenca, demanda, slotsAtivos);
        const faltaGlobal = faltaTotal - (setorFalta[w.setorIdx] ?? 0) + metrica.falta;
        const faltaQuadraticaGlobal = faltaQuadraticaTotal - (setorFaltaQuadratica[w.setorIdx] ?? 0) + metrica.faltaQuadratica;
        const excessoGlobal = excessoTotal - (setorExcesso[w.setorIdx] ?? 0) + metrica.excesso;
        const candidatoPontuacao = pontuacao(faltaGlobal, faltaQuadraticaGlobal, excessoGlobal);
        if (candidatoPontuacao >= pontuacaoAtual) continue;
        const candidatoMovimento = movimento(candidato, w.base);
        if (!melhor || candidatoPontuacao < melhor.pontuacao ||
          (candidatoPontuacao === melhor.pontuacao && candidatoMovimento < melhor.movimento)) {
          melhor = { w, candidato, pontuacao: candidatoPontuacao, movimento: candidatoMovimento };
        }
      }
    }
    if (!melhor) break;
    const novaPresenca = presencaDeHorario(melhor.candidato);
    const presencaSetor = presenca[melhor.w.setorIdx]!;
    for (let s = 0; s < SLOTS; s++) presencaSetor[s] = presencaSetor[s]! + novaPresenca[s]! - melhor.w.presenca[s]!;
    melhor.w.atual = melhor.candidato;
    melhor.w.presenca = novaPresenca;
    iteracoes++;
  }

  const estado = JSON.parse(JSON.stringify(estadoOriginal)) as EscalaState;
  const ajustes: AjusteJornada[] = [];
  for (const w of trabalhadores) {
    if (mesmoHorario(w.atual, w.base)) continue;
    const staff = estado.staff[w.staffIndex]!;
    const padrao = lerHorarioDe({
      start: staff.start, end: staff.end, breakStart: staff.breakStart, breakEnd: staff.breakEnd,
    });
    const de = horarioDeMinutos(w.base);
    const para = horarioDeMinutos(w.atual);
    const mudancas: string[] = [];
    if (w.base.start !== w.atual.start) mudancas.push(`Entrada ${de.inicio} → ${para.inicio}`);
    if (w.base.hasBreak && w.atual.hasBreak && (w.base.breakStart !== w.atual.breakStart || w.base.breakEnd !== w.atual.breakEnd)) {
      mudancas.push(`Intervalo ${de.pausa}–${de.volta} → ${para.pausa}–${para.volta}`);
    }
    if (w.base.end !== w.atual.end) mudancas.push(`Saída ${de.fim} → ${para.fim}`);
    ajustes.push({
      staffIndex: w.staffIndex, nome: w.nome, setor: w.setor, turno: w.turno,
      de, para, mudancas, minutosMovidos: movimento(w.atual, w.base),
    });

    const igualAoPadrao = padrao !== null && mesmoHorario(w.atual, padrao);
    if (igualAoPadrao) {
      if (staff.overrides) delete staff.overrides[data];
    } else {
      (staff.overrides ??= {})[data] = {
        start: para.inicio,
        end: para.fim,
        ...(w.atual.hasBreak ? { breakStart: para.pausa, breakEnd: para.volta } : {}),
      };
    }
  }

  const depois = metricasJornada(estado, d);
  if (pontuacao(depois.falta, depois.faltaQuadratica, depois.excesso) >= pontuacao(antes.falta, antes.faltaQuadratica, antes.excesso)) {
    return propostaVazia(estadoOriginal, d, data, antes, pico);
  }
  return { estado, d, data, ajustes, antes, depois, pico, iteracoes };
}

/** Roda o motor para vários dias e agrega o antes/depois. */
export function otimizarJornadaPeriodo(estadoOriginal: EscalaState, dias: number[], opcoes: OpcoesJornada = {}): PropostaJornada {
  const totalDias = diasNoMes(estadoOriginal.start);
  const alvos = Array.from(new Set(dias))
    .filter((d) => Number.isInteger(d) && d >= 0 && d < totalDias)
    .sort((a, b) => a - b);
  let estado = estadoOriginal;
  const propostas: PropostaJornadaDia[] = [];
  for (const d of alvos) {
    const proposta = otimizarJornadaDia(estado, d, opcoes);
    propostas.push(proposta);
    estado = proposta.estado;
  }
  return {
    estado,
    dias: propostas,
    ajustesTotal: propostas.reduce((n, p) => n + p.ajustes.length, 0),
    antes: agregarMetricas(estadoOriginal,propostas.map((p) => p.antes)),
    depois: agregarMetricas(estadoOriginal,propostas.map((p) => p.depois)),
  };
}
