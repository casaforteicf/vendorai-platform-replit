import {
  catalogoEscala,
  alertasCobertura,
  balancoExtras,
  chaveData,
  contar,
  dataDe,
  gruposExtra,
  type CenarioEquipe,
  type CenarioEquipeId,
  type EscalaState,
  type RiscoEquipe,
} from "./escala-ab";

export type PapelMensagem = "user" | "assistant";
export type MensagemIA = { papel: PapelMensagem; texto: string };

export type AnaliseEquipeIA = {
  cenarioRecomendado: CenarioEquipeId | "manter";
  titulo: string;
  resumo: string;
  justificativa: string;
  risco: RiscoEquipe;
  porSetor: Array<{ setor: string; situacao: string; explicacao: string }>;
  alternativas: Array<{ cenario: CenarioEquipeId; quandoUsar: string; impacto: string }>;
  resposta: string;
};

export type RespostaEquipeIA = {
  analise: AnaliseEquipeIA;
  iaDisponivel: boolean;
  aviso?: string;
};

export function detectarSimulacaoOcupacao(texto: string): number | null {
  const match = texto.match(/(\d{1,5})\s*(?:h[óo]spedes|pax|pessoas)/i);
  if (!match) return null;
  if (!/simul|ocupa|cen[áa]rio|prever|proje[cç]/i.test(texto)) return null;
  const pax = Number(match[1]);
  return Number.isFinite(pax) && pax >= 0 ? pax : null;
}

export function montarContextoIA(estado: EscalaState, d: number, cenarios: CenarioEquipe[], hoje: string) {
  const dia = estado.days[d]!;
  const data = chaveData(estado, d);
  const contagem = contar(estado)[d]!;
  const {GRUPOS,JANELAS}=catalogoEscala(estado);
  const grupos = GRUPOS.map((grupo, g) => {
    const bookings = (estado.extraPeople ?? []).filter((p) => p.bookings?.[data] === g).length;
    const presentes = contagem.ativos[g]! + bookings;
    return {
      grupo,
      janela: JANELAS[g] ?? "",
      meta: dia.targets[g] ?? 0,
      presentes,
      faltam: Math.max(0, (dia.targets[g] ?? 0) - presentes),
    };
  });
  const weekday = dataDe(estado.start, d).getDay();
  const extrasDisponiveis = (estado.extraPeople ?? [])
    .filter((p) => p.name.trim() && p.role.trim() && p.bookings?.[data] === undefined && p.days.includes(weekday))
    .map((p) => ({
      nome: p.name,
      cargo: p.role,
      grupos: gruposExtra(p).map((g) => GRUPOS[g] ?? "").filter(Boolean),
    }));
  const balanco = balancoExtras(estado, hoje).mes;
  return {
    rotuloDia: dia.date,
    pax: dia.pax,
    morning: dia.morning,
    grupos,
    colaboradores: estado.staff.map((p) => ({
      nome: p.name || "Sem nome",
      cargo: p.role,
      setor: p.sector,
      turno: p.shift,
      regime: p.regime,
      presente: p.schedule[d] === "T",
    })),
    extrasDisponiveis,
    resumoMes: {
      extrasRealizados: balanco.feitos,
      extrasAgendados: balanco.agendados,
      extrasEmAberto: balanco.abertos,
      extrasPendentes: balanco.pendentes,
      custoRealizado: Math.round(balanco.real) / 100,
      custoContratado: Math.round(balanco.contratado) / 100,
      custoEstimado: Math.round(balanco.estimado) / 100,
      custoProjecao: Math.round(balanco.projecao) / 100,
    },
    alertasMes: alertasCobertura(estado),
    cenarios: cenarios.map((c) => ({
      id: c.id,
      nome: c.nome,
      descricao: c.descricao,
      custoAdicional: c.custoAdicional,
      custoExtras: c.custoExtras,
      descoberto: c.descoberto,
      cobertura: c.cobertura,
      risco: c.risco,
      faltas: c.faltas,
      acoes: c.acoes,
      setores: c.setores,
    })),
  };
}

export async function solicitarComposicaoIA(args: {
  url: string;
  token: string;
  estado: EscalaState;
  d: number;
  hoje: string;
  hora: string;
  cenarios: CenarioEquipe[];
  cenarioSelecionado?: CenarioEquipeId | "auto";
  mensagem?: string;
  historico?: MensagemIA[];
  simulacaoPax?: number;
}): Promise<RespostaEquipeIA> {
  const resposta = await fetch(args.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${args.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      data: chaveData(args.estado, args.d),
      hoje: args.hoje,
      hora: args.hora,
      cenarioSelecionado: args.cenarioSelecionado ?? "auto",
      ...(args.mensagem ? { mensagem: args.mensagem } : {}),
      ...(args.historico?.length ? { historico: args.historico.slice(-12) } : {}),
      ...(args.simulacaoPax !== undefined ? { simulacaoPax: args.simulacaoPax } : {}),
      contexto: montarContextoIA(args.estado, args.d, args.cenarios, args.hoje),
    }),
  });
  const corpo = await resposta.json().catch(() => null) as { error?: string } & Partial<RespostaEquipeIA>;
  if (!resposta.ok) throw new Error(corpo?.error ?? "Não foi possível consultar a IA");
  if (!corpo?.analise) throw new Error("Resposta inválida da análise de equipe");
  return corpo as RespostaEquipeIA;
}
