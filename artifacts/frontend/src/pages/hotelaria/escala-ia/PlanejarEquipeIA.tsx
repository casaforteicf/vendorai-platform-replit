import { useEffect, useMemo, useState } from "react";
import { catalogoEscala, chaveData, comporCenariosEquipe, rotuloDia, simularOcupacaoEquipe, type CenarioEquipe, type CenarioEquipeId, type EscalaState } from "@/lib/escala-ab";
import { detectarSimulacaoOcupacao, solicitarComposicaoIA, type AnaliseEquipeIA, type MensagemIA } from "@/lib/escala-ia";

type Props = {
  estado: EscalaState;
  d: number;
  hoje: string;
  bloqueado: boolean;
  tenantId: string;
  token: string;
  usuarioId?: string;
  aplicar: (s: EscalaState) => void;
};

const ROTULO_RISCO: Record<string, string> = { baixo: "Baixo", medio: "Médio", alto: "Alto" };
const COR_RISCO: Record<string, string> = {
  baixo: "border-emerald-200 bg-emerald-50 text-emerald-800",
  medio: "border-amber-200 bg-amber-50 text-amber-900",
  alto: "border-red-200 bg-red-50 text-red-800",
};

const COMANDOS = [
  "Reduza os extras sem comprometer a cobertura",
  "Quem pode substituir alguém hoje?",
  "Por que falta gente neste setor?",
  "Compare os cenários por custo",
  "Quanto já gastamos e quanto vamos gastar?",
  "Simule um atendimento reforçado",
  "Simule uma ocupação de 250 hóspedes",
];

function reais(valor: number) {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function horaAtualBR() {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
}

export default function PlanejarEquipeIA({ estado, d, hoje, bloqueado, tenantId, token, usuarioId, aplicar }: Props) {
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [analise, setAnalise] = useState<AnaliseEquipeIA | null>(null);
  const [iaDisponivel, setIaDisponivel] = useState(true);
  const [aviso, setAviso] = useState<string | null>(null);
  const [cenarios, setCenarios] = useState<CenarioEquipe[] | null>(null);
  const [selecionado, setSelecionado] = useState<CenarioEquipeId | null>(null);
  const [cenarioDaAnalise, setCenarioDaAnalise] = useState<CenarioEquipeId | null>(null);
  const [snapshot, setSnapshot] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [historico, setHistorico] = useState<MensagemIA[]>([]);
  const [simulacao, setSimulacao] = useState<{ pax: number; morning: number; estado: EscalaState } | null>(null);
  const chaveAplicar = `escala:ia:aplicar:${tenantId}:${usuarioId ?? ""}`;
  const [aplicarHabilitado, setAplicarHabilitado] = useState(() => {
    try { return sessionStorage.getItem(chaveAplicar) === "1"; } catch { return false; }
  });
  useEffect(() => {
    try { sessionStorage.setItem(chaveAplicar, aplicarHabilitado ? "1" : "0"); } catch { /* sem storage */ }
  }, [aplicarHabilitado, chaveAplicar]);

  const {GRUPOS}=catalogoEscala(estado);
  const data = chaveData(estado, d);
  const url = tenantId ? `/api/tenants/${encodeURIComponent(tenantId)}/hotelaria/escalas/ia/composicao` : "";
  const cenarioSelecionado = useMemo(
    () => cenarios?.find((c) => c.id === selecionado) ?? null,
    [cenarios, selecionado],
  );
  const cenarioDaIA = useMemo(
    () => cenarios?.find((c) => c.id === cenarioDaAnalise) ?? cenarioSelecionado,
    [cenarios, cenarioDaAnalise, cenarioSelecionado],
  );

  function gerarCenarios(base = simulacao?.estado ?? estado) {
    return comporCenariosEquipe(base, d, hoje, true, horaAtualBR());
  }

  async function consultar(extra: { mensagem?: string; historico?: MensagemIA[]; estadoBase?: EscalaState; simulacaoPax?: number | null } = {}) {
    const base = extra.estadoBase ?? simulacao?.estado ?? estado;
    const simulacaoPax = extra.simulacaoPax === null ? undefined : (extra.simulacaoPax ?? simulacao?.pax);
    const novos = gerarCenarios(base);
    setCarregando(true);
    setErro(null);
    try {
      const resposta = await solicitarComposicaoIA({
        url,
        token,
        estado: base,
        d,
        hoje,
        hora: horaAtualBR(),
        cenarios: novos,
        cenarioSelecionado: selecionado ?? "auto",
        mensagem: extra.mensagem,
        historico: extra.historico,
        simulacaoPax,
      });
      setCenarios(novos);
      setSnapshot(JSON.stringify(base));
      setAnalise(resposta.analise);
      setIaDisponivel(resposta.iaDisponivel);
      setAviso(resposta.aviso ?? null);
      const escolhido: CenarioEquipeId = resposta.analise.cenarioRecomendado !== "manter"
        ? resposta.analise.cenarioRecomendado
        : (selecionado ?? novos[0]!.id);
      setSelecionado(escolhido);
      setCenarioDaAnalise(escolhido);
      return resposta;
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : String(falha));
      throw falha;
    } finally {
      setCarregando(false);
    }
  }

  function otimizar() {
    setSimulacao(null);
    setHistorico([]);
    setMensagem("");
    void consultar({ estadoBase: estado, simulacaoPax: null }).catch(() => undefined);
  }

  function enviarPergunta(texto = mensagem) {
    const limpa = texto.trim();
    if (!limpa || carregando) return;
    const paxSimulado = detectarSimulacaoOcupacao(limpa);
    let estadoBase: EscalaState | undefined;
    if (paxSimulado !== null) {
      const sim = simularOcupacaoEquipe(estado, d, paxSimulado);
      estadoBase = sim;
      setSimulacao({ pax: paxSimulado, morning: sim.days[d]!.morning, estado: sim });
    }
    const novoHistorico: MensagemIA[] = [...historico, { papel: "user", texto: limpa }];
    void consultar({
      mensagem: limpa,
      historico,
      ...(estadoBase ? { estadoBase, simulacaoPax: paxSimulado ?? undefined } : {}),
    }).then((resposta) => {
      setHistorico([...novoHistorico, { papel: "assistant", texto: resposta.analise.resposta || resposta.analise.resumo }]);
      setMensagem("");
    }).catch(() => undefined);
  }

  function sairSimulacao() {
    setSimulacao(null);
    setAnalise(null);
    setCenarios(null);
    setSelecionado(null);
    setCenarioDaAnalise(null);
    setHistorico([]);
    setMensagem("");
  }

  function aplicarCenario() {
    if (!cenarioSelecionado || carregando || simulacao) return;
    if (JSON.stringify(estado) !== snapshot) {
      window.alert("A escala mudou desde a análise. Gere uma nova proposta antes de aplicar.");
      return;
    }
    if (!window.confirm(`Aplicar o cenário ${cenarioSelecionado.nome} ao rascunho? Custo adicional estimado: ${reais(cenarioSelecionado.custoAdicional)}. Revise os horários antes de salvar.`)) return;
    aplicar(cenarioSelecionado.estado);
    setAnalise(null);
    setCenarios(null);
    setSelecionado(null);
    setCenarioDaAnalise(null);
    setHistorico([]);
    setMensagem("");
  }

  if (data < hoje) {
    return (
      <section className="my-3 rounded-xl border bg-white p-4 text-sm">
        <strong>Composição inteligente</strong>
        <p className="mt-1 text-slate-600">Selecione hoje ou uma data futura para simular a equipe com IA.</p>
      </section>
    );
  }

  return (
    <section className="my-3 space-y-3 rounded-xl border bg-white p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <strong>Composição inteligente · {rotuloDia(estado, d)}</strong>
          <p className="text-xs text-slate-600">A IA compara três cenários válidos do motor de escalas e explica a melhor decisão. Nenhuma regra cadastrada é ignorada.</p>
        </div>
        <button type="button" className="esc-btn esc-btn--primary" disabled={carregando || !token} onClick={otimizar}>
          {carregando ? "Analisando…" : "✨ Otimizar escala com IA"}
        </button>
      </div>

      {simulacao && (
        <div className="rounded border border-sky-200 bg-sky-50 p-2 text-xs text-sky-900">
          Simulação de ocupação: <b>{simulacao.pax} hóspedes</b> ({simulacao.morning} no café da manhã). Nada será aplicado ao rascunho.
          <button type="button" className="ml-2 underline" onClick={sairSimulacao}>Sair da simulação</button>
        </div>
      )}
      {erro && <p className="rounded border border-red-200 bg-red-50 p-2 text-red-800">{erro}</p>}
      {aviso && <p className="rounded border border-amber-200 bg-amber-50 p-2 text-amber-900">{aviso}</p>}
      {!analise && !erro && (
        <p className="text-slate-600">Clique em <b>Otimizar escala com IA</b> para receber a recomendação, alternativas, comparativo por setor e custo.</p>
      )}

      {analise && cenarios && cenarioSelecionado && (
        <>
          <div className={`rounded-lg border p-3 ${COR_RISCO[cenarioDaIA?.risco ?? analise.risco] ?? "border-slate-200"}`}>
            <div className="flex flex-wrap items-center gap-2">
              <strong>{analise.titulo}</strong>
              <span className="rounded-full border px-2 py-0.5 text-xs">Risco: {ROTULO_RISCO[cenarioDaIA?.risco ?? analise.risco]}</span>
              <span className="rounded-full border px-2 py-0.5 text-xs">Cobertura: {(cenarioDaIA ?? cenarioSelecionado).cobertura.toFixed(1)}%</span>
              <span className="rounded-full border px-2 py-0.5 text-xs">Custo adicional: {reais((cenarioDaIA ?? cenarioSelecionado).custoAdicional)}</span>
              <span className="rounded-full border px-2 py-0.5 text-xs">Extras no dia: {reais((cenarioDaIA ?? cenarioSelecionado).custoExtras)}</span>
              {!iaDisponivel && <span className="rounded-full border px-2 py-0.5 text-xs">Análise determinística</span>}
            </div>
            <p className="mt-1">{analise.resumo}</p>
            <p className="mt-1 text-xs opacity-80">{analise.justificativa}</p>
          </div>

          <div className="grid gap-2 md:grid-cols-3">
            {cenarios.map((c) => {
              const ativo = c.id === cenarioSelecionado.id;
              return (
                <button key={c.id} type="button" onClick={() => setSelecionado(c.id)}
                  className={`rounded-lg border p-3 text-left transition ${ativo ? "border-slate-900 ring-1 ring-slate-900" : "border-slate-200 hover:border-slate-400"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <b>{c.nome}</b>
                    <span className={`rounded-full border px-2 py-0.5 text-xs ${COR_RISCO[c.risco] ?? ""}`}>{ROTULO_RISCO[c.risco]}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">{c.descricao}</p>
                  <p className="mt-2 text-xs font-medium">Extras: {c.acoes.filter((a) => a.tipo === "extra").length} · Custo adicional: {reais(c.custoAdicional)}</p>
                  <p className="text-xs">Extras no dia: {reais(c.custoExtras)}</p>
                  <p className="text-xs">Vagas restantes: {c.faltas.reduce((a, b) => a + b, 0)} · Cobertura: {c.cobertura.toFixed(1)}%</p>
                </button>
              );
            })}
          </div>

          {cenarioSelecionado.id !== cenarioDaAnalise && cenarioDaIA && (
            <p className="rounded border border-slate-200 bg-slate-50 p-2 text-xs text-slate-700">Prévia do cenário {cenarioSelecionado.nome}. A recomendação da IA permanece: {cenarioDaIA.nome}.</p>
          )}
          <div className="rounded-lg border p-3">
            <strong>Comparativo por setor · {cenarioSelecionado.nome}</strong>
            <div className="mt-2 overflow-auto">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead>
                  <tr className="border-b text-slate-500">
                    <th className="py-1 pr-2">Setor</th>
                    <th className="py-1 pr-2 text-right">Necessárias</th>
                    <th className="py-1 pr-2 text-right">Disponíveis</th>
                    <th className="py-1 pr-2 text-right">Faltam</th>
                    <th className="py-1">Leitura da IA</th>
                  </tr>
                </thead>
                <tbody>
                  {cenarioSelecionado.setores.map((s) => {
                    const explicacao = cenarioSelecionado.id === cenarioDaAnalise
                      ? (analise.porSetor.find((p) => p.setor === s.setor)?.explicacao ?? "")
                      : "";
                    return (
                      <tr key={s.setor} className="border-b last:border-0">
                        <td className="py-1 pr-2 font-medium">{s.setor}</td>
                        <td className="py-1 pr-2 text-right">{s.necessarios}</td>
                        <td className="py-1 pr-2 text-right">{s.disponiveis}</td>
                        <td className={`py-1 pr-2 text-right font-semibold ${s.faltam > 0 ? "text-red-700" : "text-emerald-700"}`}>{s.faltam}</td>
                        <td className="py-1 text-slate-600">{s.necessarios===0?"Sem demanda informada. Confira as metas.":explicacao || (s.faltam > 0 ? "Vaga sem cobertura neste cenário." : "Meta atendida.")}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-slate-500">Sobra de um setor não compensa a falta de outro. Tempo sem cobertura (minutos-pessoa): {cenarioSelecionado.setores.map((s) => `${s.setor} ${s.antes} → ${s.depois}`).join(" · ")}.</p>
          </div>

          <div className="rounded-lg border p-3">
            <strong>Solução sugerida</strong>
            {cenarioSelecionado.acoes.length === 0 && <p className="mt-1 text-slate-600">Nenhuma nova alocação necessária neste cenário.</p>}
            {cenarioSelecionado.acoes.map((a, i) => (
              <p key={i} className="mt-1"><b>{a.nome}</b> · {GRUPOS[a.grupo] ?? "Turno"} · {a.valor > 0 ? reais(a.valor) : "Sem diária adicional"}<br /><span className="text-xs text-slate-600">{a.motivo}</span></p>
            ))}
          </div>

          <div className="rounded-lg border p-3">
            <strong>Converse com a Vendi</strong>
            <div className="mt-2 flex flex-wrap gap-1">
              {COMANDOS.map((c) => (
                <button key={c} type="button" className="rounded-full border px-2 py-1 text-xs hover:bg-slate-50" disabled={carregando} onClick={() => enviarPergunta(c)}>{c}</button>
              ))}
            </div>
            {historico.length > 0 && (
              <div className="mt-2 max-h-56 space-y-2 overflow-auto rounded bg-slate-50 p-2">
                {historico.map((m, i) => (
                  <p key={i} className="whitespace-pre-wrap text-xs"><b>{m.papel === "user" ? "Você" : "Vendi IA"}:</b> {m.texto}</p>
                ))}
              </div>
            )}
            <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); enviarPergunta(); }}>
              <input className="min-w-0 flex-1 rounded border p-2 text-sm" value={mensagem} placeholder="Ex.: por que preciso de 3 na confeitaria?" onChange={(e) => setMensagem(e.target.value)} disabled={carregando} />
              <button type="submit" className="esc-btn" disabled={carregando || !mensagem.trim()}>Perguntar</button>
            </form>
          </div>

          <div className="rounded-lg border p-3">
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={aplicarHabilitado} onChange={(e) => setAplicarHabilitado(e.target.checked)} />
              <span>
                <b>Habilitar aplicação no rascunho nesta sessão</b>
                <span className="block text-xs text-slate-600">Por padrão a IA só propõe. Ao habilitar, você ainda precisa confirmar antes de alterar a escala.</span>
              </span>
            </label>
            {aplicarHabilitado && !simulacao && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" className="esc-btn esc-btn--primary" disabled={bloqueado || carregando} onClick={aplicarCenario}>
                  Aplicar cenário {cenarioSelecionado.nome} ao rascunho
                </button>
                {bloqueado && <span className="text-xs text-slate-600">A aplicação exige um rascunho editável e sem conflito de versão.</span>}
              </div>
            )}
            {simulacao && <p className="mt-2 text-xs text-slate-600">A aplicação fica indisponível durante uma simulação de ocupação.</p>}
          </div>
        </>
      )}
    </section>
  );
}
