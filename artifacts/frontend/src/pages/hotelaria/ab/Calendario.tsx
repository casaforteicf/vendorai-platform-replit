import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import {
  criarCotacao,
  listarFornecedores,
  listarNecessidadesPlanejamento,
  type AbAuth,
  type Fornecedor,
  type NecessidadePlanejamento,
} from "@/lib/ab/client";
import { abFetch, formatarDataBR, formatarNumero, hojeISO, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, botaoPrimarioClass, Campo, Card, inputClass } from "@/components/ab/AbPage";

/**
 * Calendário operacional do restaurante.
 *
 * Abre o mês, permite abrir o dia (serviços, pessoas, briefing) e selecionar
 * dias para pedir orçamento. A ordem de compra NÃO nasce aqui: ela só é gerada
 * depois de receber os orçamentos e escolher o fornecedor em Cotações.
 */

type Servico = {
  previsao: { id: string; pessoas: number; equivalentes: number | null } | null;
  sugestaoPessoas: number | null;
  origem: "calculada" | "confirmada" | "sem_dados";
};

type Dia = {
  data: string;
  ocupacao: { adultos: number | null; criancas: number | null } | null;
  servicos: Record<string, Servico>;
};

type RespostaDemanda = { dias: Dia[]; servicos: string[] };

const ROTULOS: Record<string, string> = {
  cafe_manha: "Café da manhã",
  lanche_manha: "Lanche da manhã",
  almoco: "Almoço",
  lanche_tarde: "Lanche da tarde",
  jantar: "Jantar",
  refeitorio: "Refeitório",
  evento: "Eventos",
};

const DIAS_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function iso(ano: number, mes: number, dia: number): string {
  return `${ano}-${String(mes + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

function inicioDoMes(referencia: string): string {
  const [ano, mes] = referencia.split("-").map(Number);
  return iso(ano!, (mes ?? 1) - 1, 1);
}

function fimDoMes(referencia: string): string {
  const [ano, mes] = referencia.split("-").map(Number);
  const ultimo = new Date(Date.UTC(ano!, mes!, 0)).getUTCDate();
  return iso(ano!, (mes ?? 1) - 1, ultimo);
}

function somarMes(referencia: string, delta: number): string {
  const [ano, mes] = referencia.split("-").map(Number);
  const base = new Date(Date.UTC(ano!, (mes ?? 1) - 1 + delta, 1));
  return iso(base.getUTCFullYear(), base.getUTCMonth(), 1);
}

export default function Calendario() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);

  const [mesRef, setMesRef] = useState(() => inicioDoMes(hojeISO()));
  const [dados, setDados] = useState<RespostaDemanda | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [diaAberto, setDiaAberto] = useState<string | null>(null);
  const [selecionados, setSelecionados] = useState<string[]>([]);

  const [orcamentoAberto, setOrcamentoAberto] = useState(false);
  const [necessidades, setNecessidades] = useState<NecessidadePlanejamento[]>([]);
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([]);
  const [comprarSelecionados, setComprarSelecionados] = useState<string[]>([]);
  const [fornecedoresSelecionados, setFornecedoresSelecionados] = useState<string[]>([]);
  const [carregandoOrcamento, setCarregandoOrcamento] = useState(false);
  const [criando, setCriando] = useState(false);
  const [cotacaoCriada, setCotacaoCriada] = useState<string | null>(null);

  async function carregar(referencia = mesRef) {
    if (!auth.token || !auth.tenantId) return;
    setCarregando(true);
    setErro(null);
    try {
      setDados(await abFetch<RespostaDemanda>(auth, `/demanda?dataInicio=${inicioDoMes(referencia)}&dataFim=${fimDoMes(referencia)}`));
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregar(mesRef);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId, mesRef]);

  const porData = useMemo(() => new Map((dados?.dias ?? []).map((dia) => [dia.data, dia])), [dados]);
  const servicos = dados?.servicos?.length ? dados.servicos : Object.keys(ROTULOS);

  const grade = useMemo(() => {
    const [ano, mes] = mesRef.split("-").map(Number);
    const primeiro = new Date(Date.UTC(ano!, (mes ?? 1) - 1, 1));
    const diasNoMes = new Date(Date.UTC(ano!, mes!, 0)).getUTCDate();
    const vazios = primeiro.getUTCDay();
    const celulas: Array<string | null> = Array.from({ length: vazios }, () => null);
    for (let dia = 1; dia <= diasNoMes; dia += 1) celulas.push(iso(ano!, (mes ?? 1) - 1, dia));
    return celulas;
  }, [mesRef]);

  function alternarDia(data: string) {
    setSelecionados((atual) => atual.includes(data) ? atual.filter((item) => item !== data) : [...atual, data].sort());
  }

  async function abrirOrcamento() {
    if (selecionados.length === 0) return;
    const inicio = selecionados[0]!;
    const fim = selecionados[selecionados.length - 1]!;
    setOrcamentoAberto(true);
    setCotacaoCriada(null);
    setCarregandoOrcamento(true);
    setErro(null);
    try {
      const [necessidade, listaFornecedores] = await Promise.all([
        listarNecessidadesPlanejamento(auth, { dataInicio: inicio, dataFim: fim }),
        listarFornecedores(auth),
      ]);
      const compraveis = necessidade.necessidades.filter((item) => item.comprar > 0);
      setNecessidades(compraveis);
      setComprarSelecionados(compraveis.map((item) => item.insumoId));
      setFornecedores(listaFornecedores);
      setFornecedoresSelecionados(listaFornecedores.map((item) => item.id));
    } catch (falha) {
      setErro(mensagemApi(falha));
      setOrcamentoAberto(false);
    } finally {
      setCarregandoOrcamento(false);
    }
  }

  async function enviarCotacao() {
    if (selecionados.length === 0 || comprarSelecionados.length === 0 || fornecedoresSelecionados.length === 0) return;
    setCriando(true);
    setErro(null);
    try {
      const inicio = selecionados[0]!;
      const fim = selecionados[selecionados.length - 1]!;
      const itens = necessidades
        .filter((item) => comprarSelecionados.includes(item.insumoId))
        .map((item) => ({ insumoId: item.insumoId, quantidade: Math.round(item.comprar * 1000) / 1000 }));
      const cotacao = await criarCotacao(auth, {
        dataInicio: inicio,
        dataFim: fim,
        observacao: `Solicitada pelo calendário — ${selecionados.length} dia(s) selecionado(s).`,
        itens,
        fornecedorIds: fornecedoresSelecionados,
      });
      setCotacaoCriada(cotacao.id);
      setAviso("Orçamento solicitado. Receba as respostas e escolha o fornecedor em Cotações para gerar a ordem de compra.");
      setSelecionados([]);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setCriando(false);
    }
  }

  const dia = diaAberto ? porData.get(diaAberto) ?? null : null;

  return (
    <AbPage
      titulo="Calendário operacional"
      descricao="Abra o dia para ver os serviços e o briefing. Selecione dias para solicitar orçamento — a ordem de compra só nasce depois da análise das respostas."
      erro={erro}
      aviso={aviso}
      carregando={carregando}
    >
      <Card
        titulo={mesRef.slice(0, 7)}
        descricao="Clique no dia para abrir. Use a caixa de seleção para incluir o dia no pedido de orçamento."
        acoes={
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={botaoClass} onClick={() => setMesRef(somarMes(mesRef, -1))}>← Mês anterior</button>
            <button type="button" className={botaoClass} onClick={() => setMesRef(inicioDoMes(hojeISO()))}>Hoje</button>
            <button type="button" className={botaoClass} onClick={() => setMesRef(somarMes(mesRef, 1))}>Próximo mês →</button>
          </div>
        }
      >
        <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground">
          {DIAS_SEMANA.map((nome) => <div key={nome} className="p-1">{nome}</div>)}
        </div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {grade.map((data, indice) => {
            if (!data) return <div key={`vazio-${indice}`} className="min-h-[92px] rounded-md bg-muted/20" />;
            const info = porData.get(data);
            const confirmadas = info ? Object.values(info.servicos).filter((item) => item.origem === "confirmada").length : 0;
            const pessoas = info
              ? Object.values(info.servicos).reduce((soma, item) => soma + (item.previsao?.pessoas ?? 0), 0)
              : 0;
            const marcado = selecionados.includes(data);
            return (
              <div
                key={data}
                className={`min-h-[92px] rounded-md border p-1 text-left ${marcado ? "border-primary bg-primary/5" : "bg-card"}`}
              >
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setDiaAberto(data)}
                    className="rounded px-1 text-sm font-semibold hover:underline"
                    title="Abrir o dia"
                  >
                    {Number(data.slice(8, 10))}
                  </button>
                  <input
                    type="checkbox"
                    checked={marcado}
                    onChange={() => alternarDia(data)}
                    aria-label={`Selecionar ${formatarDataBR(data)} para orçamento`}
                  />
                </div>
                {info ? (
                  <button type="button" onClick={() => setDiaAberto(data)} className="mt-1 block w-full text-left text-[11px] text-muted-foreground hover:text-foreground">
                    <span className="block">{confirmadas} confirmado(s)</span>
                    <span className="block tabular-nums">{formatarNumero(pessoas)} pessoas</span>
                  </button>
                ) : (
                  <p className="mt-1 text-[11px] text-muted-foreground">sem dados</p>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3">
          <span className="text-sm">{selecionados.length} dia(s) selecionado(s)</span>
          <button type="button" className={botaoPrimarioClass} disabled={selecionados.length === 0} onClick={() => void abrirOrcamento()}>
            Solicitar orçamento do período
          </button>
          {selecionados.length > 0 ? (
            <button type="button" className={botaoClass} onClick={() => setSelecionados([])}>Limpar seleção</button>
          ) : null}
          <Link href="/hotelaria/restaurante/cotacoes" className={`${botaoClass} ml-auto`}>Cotações e análise</Link>
        </div>
      </Card>

      {diaAberto ? (
        <Card
          titulo={`Dia ${formatarDataBR(diaAberto)}`}
          descricao="Serviços do dia com público e situação do briefing. Sem previsão confirmada, o briefing ainda não existe."
          acoes={<button type="button" className={botaoClass} onClick={() => setDiaAberto(null)}>Fechar dia</button>}
        >
          <div className="mb-2 text-sm text-muted-foreground">
            {dia?.ocupacao
              ? `Ocupação: ${formatarNumero(dia.ocupacao.adultos)} adultos + ${formatarNumero(dia.ocupacao.criancas)} crianças`
              : "Ocupação não lançada para este dia."}
          </div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {servicos.map((servico) => {
              const item = dia?.servicos[servico];
              const pessoas = item?.previsao?.pessoas ?? item?.sugestaoPessoas ?? null;
              return (
                <div key={servico} className="rounded-lg border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium">{ROTULOS[servico] ?? servico}</p>
                    <span className={`rounded-full px-2 py-0.5 text-xs ${
                      item?.origem === "confirmada" ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                        : item?.origem === "calculada" ? "bg-sky-500/10 text-sky-800 dark:text-sky-300"
                          : "bg-muted text-muted-foreground"
                    }`}>
                      {item?.origem === "confirmada" ? "briefing pronto" : item?.origem === "calculada" ? "sugestão" : "sem dado"}
                    </span>
                  </div>
                  <p className="mt-1 text-sm tabular-nums">{pessoas === null ? "—" : `${formatarNumero(pessoas)} pessoas`}</p>
                  <div className="mt-2 flex flex-wrap gap-1 text-xs">
                    <Link href="/hotelaria/restaurante/demanda" className="rounded border px-2 py-0.5 hover:bg-muted">Abrir demanda</Link>
                    <Link href="/hotelaria/restaurante/cardapios" className="rounded border px-2 py-0.5 hover:bg-muted">Cardápio</Link>
                    <Link href="/hotelaria/restaurante/producao" className="rounded border px-2 py-0.5 hover:bg-muted">Produção</Link>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Para gerar o briefing de um serviço, confirme a previsão em Demanda (abre no serviço do dia). O briefing de produção é gerado pela ocupação e pelas previsões confirmadas.
          </p>
        </Card>
      ) : null}

      {orcamentoAberto ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border bg-card p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Solicitação de orçamento</p>
                <h2 className="text-lg font-semibold">
                  {selecionados.length > 0 ? `${formatarDataBR(selecionados[0]!)} → ${formatarDataBR(selecionados[selecionados.length - 1]!)}` : "Período"}
                </h2>
                <p className="text-xs text-muted-foreground">
                  Itens calculados pela necessidade do período (cardápio × ficha × previsão − estoque disponível).
                </p>
              </div>
              <button type="button" className={botaoClass} onClick={() => setOrcamentoAberto(false)}>Fechar</button>
            </div>

            {cotacaoCriada ? (
              <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm">
                <p className="font-medium">Orçamento solicitado.</p>
                <p className="mt-1 text-muted-foreground">Agora receba as respostas em Cotações e escolha o fornecedor — a escolha gera a ordem de compra.</p>
                <Link href="/hotelaria/restaurante/cotacoes" className={`${botaoPrimarioClass} mt-2 inline-block`}>Ir para Cotações</Link>
              </div>
            ) : carregandoOrcamento ? (
              <p className="mt-4 text-sm text-muted-foreground">Calculando necessidades do período…</p>
            ) : necessidades.length === 0 ? (
              <p className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
                Nada a comprar no período: ou não há cardápio com ficha, ou o estoque cobre a necessidade. Confira fichas, cardápios e saldos antes de pedir orçamento.
              </p>
            ) : (
              <div className="mt-4 space-y-4 text-sm">
                <div>
                  <p className="font-medium">Itens a cotar ({comprarSelecionados.length}/{necessidades.length})</p>
                  <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border">
                    <table className="w-full text-sm">
                      <thead className="text-left text-muted-foreground">
                        <tr>
                          <th className="p-2"><input
                            type="checkbox"
                            aria-label="Selecionar todos os itens"
                            checked={comprarSelecionados.length === necessidades.length}
                            onChange={(evento) => setComprarSelecionados(evento.target.checked ? necessidades.map((item) => item.insumoId) : [])}
                          /></th>
                          <th className="p-2">Insumo</th>
                          <th className="p-2 text-right">Necessário</th>
                          <th className="p-2 text-right">Disponível</th>
                          <th className="p-2 text-right">Comprar</th>
                          <th className="p-2">Un.</th>
                        </tr>
                      </thead>
                      <tbody>
                        {necessidades.map((item) => (
                          <tr key={item.insumoId} className="border-t">
                            <td className="p-2"><input
                              type="checkbox"
                              checked={comprarSelecionados.includes(item.insumoId)}
                              onChange={(evento) => setComprarSelecionados((atual) => evento.target.checked ? [...atual, item.insumoId] : atual.filter((id) => id !== item.insumoId))}
                            /></td>
                            <td className="p-2">{item.insumoNome}</td>
                            <td className="p-2 text-right tabular-nums">{formatarNumero(item.necessario, 2)}</td>
                            <td className="p-2 text-right tabular-nums">{formatarNumero(item.disponivel, 2)}</td>
                            <td className="p-2 text-right font-medium tabular-nums">{formatarNumero(item.comprar, 2)}</td>
                            <td className="p-2 text-muted-foreground">{item.unidade}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <p className="font-medium">Fornecedores a convidar</p>
                  {fornecedores.length === 0 ? (
                    <p className="mt-1 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
                      Nenhum fornecedor ativo cadastrado. Cadastre em Fornecedores para pedir orçamento.
                    </p>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {fornecedores.map((fornecedor) => (
                        <label key={fornecedor.id} className="inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
                          <input
                            type="checkbox"
                            checked={fornecedoresSelecionados.includes(fornecedor.id)}
                            onChange={(evento) => setFornecedoresSelecionados((atual) => evento.target.checked ? [...atual, fornecedor.id] : atual.filter((id) => id !== fornecedor.id))}
                          />
                          {fornecedor.nome}
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                  <button
                    type="button"
                    className={botaoPrimarioClass}
                    disabled={criando || comprarSelecionados.length === 0 || fornecedoresSelecionados.length === 0}
                    onClick={() => void enviarCotacao()}
                  >
                    {criando ? "Solicitando…" : "Solicitar orçamento"}
                  </button>
                  <p className="text-xs text-muted-foreground">
                    A ordem de compra não é gerada agora: ela vem depois, ao escolher o orçamento vencedor.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </AbPage>
  );
}
