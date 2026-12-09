import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { CalendarRange, ClipboardList, Loader2, Package, RefreshCw, Users } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { criarOrdemCompraManual, type AbAuth } from "@/lib/ab/client";
import { abFetch, mensagemApi } from "@/lib/ab/http";
import { formatarQuantidadeCompra, totaisPorUnidade } from "@/lib/ab/unidades-compra";
import { AbPage, botaoClass, botaoPrimarioClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

/**
 * Planejamento mensal: previsão de hóspedes → briefings → cardápio semanal
 * repetido → compras descontando estoque e pedidos em aberto.
 *
 * Nenhum número é inventado: totais vêm do operador, briefings dos parâmetros
 * de adesão e compras das fichas vinculadas ao cardápio.
 */

type Matriz = { id: string; nome: string; servico: string; finalidadeConfirmada: boolean; status: string; resumo: { itens: number; vinculados: number } };

type Compra = {
  insumoId: string | null;
  insumoNome: string;
  unidade: string;
  necessario: number;
  /** Quanto do necessário vem de item comprado de fornecedor. */
  comprados?: number;
  categoria?: string | null;
  subcategoria?: string | null;
  estoque: number;
  pedidosEmAberto: number;
  estoqueSeguranca: number;
  comprar: number;
  mediaDiaria: number;
  diasComDemanda: number;
  porSemana: Array<{ semana: string; quantidade: number }>;
  catalogoPendente: boolean;
  unidadeCompativel: boolean;
};

type Compras = {
  mes: string;
  diasComCardapio: number;
  diasPendentes: string[];
  servicosPendentes: string[];
  itens: number;
  semanas: string[];
  porInsumo: Compra[];
  totais: { necessario: number; comprar: number; semCatalogo: number };
  metodo: string;
  avisos: string[];
};

const SERVICOS: Record<string, string> = {
  cafe_manha: "Café da manhã", lanche_manha: "Lanche da manhã", almoco: "Almoço",
  lanche_tarde: "Lanche da tarde", jantar: "Jantar", refeitorio: "Refeitório", evento: "Eventos", outro: "Não confirmado",
};

const SERVICOS_PLANEJADOS = [
  { chave: "cafe_manha", rotulo: "Café da manhã" },
  { chave: "almoco", rotulo: "Almoço" },
  { chave: "jantar", rotulo: "Jantar" },
] as const;

function mesAtual(): string {
  const agora = new Date();
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}`;
}

function periodoDoMes(mes: string): { inicio: string; fim: string } {
  const [ano, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(ano!, m!, 0)).getUTCDate();
  return { inicio: `${mes}-01`, fim: `${mes}-${String(ultimo).padStart(2, "0")}` };
}

function numero(valor: string): number {
  const n = Number(valor.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export default function PlanejamentoMensal() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [tenantId, token]);

  const search = useSearch();
  const [, navegar] = useLocation();
  const [mes, setMes] = useState(() => {
    const informado = new URLSearchParams(search).get("mes");
    return informado && /^\d{4}-(0[1-9]|1[0-2])$/.test(informado) ? informado : mesAtual();
  });
  const [datasSelecionadas, setDatasSelecionadas] = useState<string[]>([]);
  const [datasDaCompra, setDatasDaCompra] = useState<string[]>([]);
  const [ordemCriada, setOrdemCriada] = useState(false);
  const criandoOrdem = useRef(false);
  const { inicio, fim } = periodoDoMes(mes);
  const dias = Array.from({ length: Number(fim.slice(-2)) }, (_, i) => `${mes}-${String(i + 1).padStart(2, "0")}`);
  const primeiroDia = new Date(`${inicio}T00:00:00Z`).getUTCDay();
  const urlImpressao = "/hotelaria/restaurante/briffing/imprimir";
  const rotuloData = (data: string) => data.split("-").reverse().join("/");
  const linkDia = (data: string) => `${urlImpressao}?data=${data}&origem=mensal`;
  const [adultos, setAdultos] = useState("");
  const [criancas, setCriancas] = useState("");
  const [uh, setUh] = useState("");
  const [fator, setFator] = useState("1.3");
  const [matrizes, setMatrizes] = useState<Matriz[]>([]);
  const [selecao, setSelecao] = useState<Record<string, string>>({});
  const [compras, setCompras] = useState<Compras | null>(null);
  /** Linhas removidas da ordem desta seleção (chave insumo+unidade). */
  const [excluidos, setExcluidos] = useState<Set<string>>(new Set());
  const [filtroCategoria, setFiltroCategoria] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !tenantId) return;
    void abFetch<{ matrizes: Matriz[] }>(auth, "/cardapios/matrizes")
      .then((resposta) => {
        setMatrizes(resposta.matrizes);
        const inicial: Record<string, string> = {};
        for (const servico of SERVICOS_PLANEJADOS) {
          const confirmada = resposta.matrizes.find((matriz) => matriz.finalidadeConfirmada && matriz.servico === servico.chave);
          if (confirmada) inicial[servico.chave] = confirmada.id;
        }
        setSelecao(inicial);
      })
      .catch(() => setMatrizes([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId]);

  async function executar(nome: string, acao: () => Promise<string>) {
    setErro(null);
    setAviso(null);
    setOcupado(nome);
    try {
      setAviso(await acao());
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setOcupado(null);
    }
  }

  async function salvarPrevisao() {
    await executar("previsao", async () => {
      const resposta = await abFetch<{ gravados: number; preservados: number; totais: { pessoas: number } }>(auth, "/planejamento/previsao-mensal", {
        method: "POST",
        body: JSON.stringify({
          mes,
          adultos: Math.round(numero(adultos)),
          criancas: Math.round(numero(criancas)),
          uh: uh.trim() ? Math.round(numero(uh)) : null,
          fatorFimSemana: numero(fator) || 1.3,
          sobrescrever: false,
        }),
      });
      return `Previsão salva: ${resposta.gravados} dia(s), ${resposta.totais.pessoas} hóspedes; ${resposta.preservados} dia(s) preservado(s).`;
    });
  }

  async function gerarBriefings() {
    await executar("briefings", async () => {
      const { inicio, fim } = periodoDoMes(mes);
      const resposta = await abFetch<{ criadas: number; preservadas: number; semDados: number; avisos: string[] }>(auth, "/planejamento/briefings-periodo", {
        method: "POST",
        body: JSON.stringify({ dataInicio: inicio, dataFim: fim, sobrescrever: false }),
      });
      return `Briefings: ${resposta.criadas} criado(s), ${resposta.preservadas} preservado(s), ${resposta.semDados} dia(s) sem previsão.${resposta.avisos.length ? ` ${resposta.avisos.join(" ")}` : ""}`;
    });
  }

  async function gerarCardapiosServico(chave: string, rotulo: string) {
    const matrizId = selecao[chave];
    if (!matrizId) {
      setErro(`Sem matriz confirmada para ${rotulo}. Confirme ou crie a matriz desse serviço.`);
      return;
    }
    await executar(`cardapios-${chave}`, async () => {
      const { inicio, fim } = periodoDoMes(mes);
      const resposta = await abFetch<{ criados: number; pulados: number }>(auth, `/cardapios/matrizes/${matrizId}/gerar-periodo`, {
        method: "POST",
        body: JSON.stringify({ dataInicio: inicio, dataFim: fim, sobrescrever: false }),
      });
      return `${rotulo}: ${resposta.criados} cardápio(s) criado(s), ${resposta.pulados} dia(s) pulado(s).`;
    });
  }

  async function gerarTodos() {
    setErro(null);
    setAviso(null);
    setOcupado("cardapios");
    const mensagens: string[] = [];
    try {
      const { inicio, fim } = periodoDoMes(mes);
      for (const servico of SERVICOS_PLANEJADOS) {
        const matrizId = selecao[servico.chave];
        if (!matrizId) {
          mensagens.push(`${servico.rotulo}: sem matriz confirmada`);
          continue;
        }
        const resposta = await abFetch<{ criados: number; pulados: number }>(auth, `/cardapios/matrizes/${matrizId}/gerar-periodo`, {
          method: "POST",
          body: JSON.stringify({ dataInicio: inicio, dataFim: fim, sobrescrever: false }),
        });
        mensagens.push(`${servico.rotulo}: ${resposta.criados} criado(s), ${resposta.pulados} pulado(s)`);
      }
      setAviso(mensagens.join(" · "));
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setOcupado(null);
    }
  }

  async function carregarCompras(datas: string[] = []) {
    setCompras(null);
    setOrdemCriada(false);
    await executar("compras", async () => {
      const params = new URLSearchParams({ mes, estoqueSegurancaPercentual: "10" });
      if (datas.length) params.set("dias", datas.join(","));
      const resposta = await abFetch<Compras>(auth, `/planejamento/compras-mensal?${params}`);
      setDatasDaCompra(datas);
      setCompras(resposta);
      setExcluidos(new Set());
      setFiltroCategoria("");
      return `Compras calculadas para ${resposta.diasComCardapio} dia(s) com cardápio e previsão.`;
    });
  }

  async function comprarSoEste(item: Compra) {
    if (ocupado !== null) return;
    if (!item.insumoId || item.catalogoPendente || !item.unidadeCompativel) {
      setErro("Este item precisa de insumo vinculado ao catálogo e unidade compatível para a compra pontual.");
      return;
    }
    if (item.comprar <= 0) {
      setErro("Este insumo não tem quantidade a comprar.");
      return;
    }
    setOcupado("pontual");
    setErro(null);
    setAviso(null);
    try {
      const ordem = await criarOrdemCompraManual(auth, {
        itens: [{ insumoId: item.insumoId, quantidade: item.comprar, unidade: item.unidade }],
      });
      setAviso(`Compra pontual de ${item.insumoNome} criada com ${ordem.itens.length} item(ns). Revise e aprove em Compras.`);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setOcupado(null);
    }
  }

  const chaveItem = (item: Compra) => `${item.insumoId ?? item.insumoNome}|${item.unidade}`;
  const corteProteinaPendente = (item: Compra) => item.categoria === "Proteína" && /a definir/i.test(item.subcategoria ?? "");
  const itensComprar = (compras?.porInsumo ?? [])
    .filter((item) => item.comprar > 0)
    .filter((item) => !excluidos.has(chaveItem(item)));
  const categoriasDisponiveis = [...new Set((compras?.porInsumo ?? []).map((item) => item.categoria).filter(Boolean))] as string[];
  const linhasVisiveis = (compras?.porInsumo ?? []).filter((item) => !filtroCategoria || item.categoria === filtroCategoria);
  const linhasIncluidas = linhasVisiveis.filter((item) => !excluidos.has(chaveItem(item)));
  const totalNecessario = totaisPorUnidade(linhasIncluidas.map((item) => ({ valor: item.necessario, unidade: item.unidade })));
  const totalComprar = totaisPorUnidade(linhasIncluidas.map((item) => ({ valor: item.comprar, unidade: item.unidade })));
  const podeCriar = Boolean(datasDaCompra.length && compras
    && compras.diasComCardapio === datasDaCompra.length && compras.diasPendentes?.length === 0
    && compras.servicosPendentes?.length === 0 && itensComprar.length > 0 && itensComprar.length <= 200
    && itensComprar.every((item) => item.insumoId && !item.catalogoPendente && item.unidadeCompativel && !corteProteinaPendente(item))
    && new Set(itensComprar.map((item) => item.insumoId)).size === itensComprar.length);

  async function criarOrdem() {
    if (criandoOrdem.current || !podeCriar || ordemCriada || ocupado) return;
    criandoOrdem.current = true;
    try {
      await executar("ordem", async () => {
        await criarOrdemCompraManual(auth, {
          diasPlanejados: datasDaCompra,
          itens: itensComprar.flatMap((item) => item.insumoId
            ? [{ insumoId: item.insumoId, quantidade: item.comprar, unidade: item.unidade }]
            : []),
        });
        setOrdemCriada(true);
        return "Ordem sugerida disponível. Revise os preços e o fornecedor em Compras.";
      });
    } finally {
      criandoOrdem.current = false;
    }
  }

  const totalPessoas = numero(adultos) + numero(criancas);

  function mudarMes(valor: string) {
    setMes(valor || mesAtual());
    setDatasSelecionadas([]);
    setCompras(null);
    setDatasDaCompra([]);
  }

  function selecionarData(data: string) {
    setDatasSelecionadas((atual) => atual.includes(data) ? atual.filter((dia) => dia !== data) : [...atual, data].sort());
    setCompras(null);
    setDatasDaCompra([]);
  }


  return (
    <AbPage
      titulo="Planejamento mensal"
      descricao="Informe os hóspedes previstos do mês; o sistema distribui por dia, gera briefings, repete o cardápio semanal e calcula compras descontando estoque e pedidos em aberto."
      erro={erro}
      aviso={aviso}
      acoes={<Link href="/hotelaria/restaurante/demanda" className={botaoClass}>Ver demanda</Link>}
    >
      <Card titulo="Calendário de serviços" acoes={
        <Campo label="Mês"><input type="month" className={inputClass} value={mes} disabled={ocupado !== null} onChange={(e) => mudarMes(e.target.value)} /></Campo>
      }>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="mr-auto text-sm" aria-live="polite">{datasSelecionadas.length} dia(s) selecionado(s)</span>
          {datasSelecionadas.length > 0 ? (
            <Link href={`${urlImpressao}?dias=${encodeURIComponent(datasSelecionadas.join(","))}`} className={botaoClass}>Imprimir briefing e cardápio</Link>
          ) : <button type="button" className={botaoClass} disabled>Imprimir briefing e cardápio</button>}
          <button type="button" className={botaoPrimarioClass} disabled={!datasSelecionadas.length || ocupado !== null} onClick={() => void carregarCompras(datasSelecionadas)}>Calcular compras da seleção</button>
          <button type="button" className={botaoClass} disabled={!datasSelecionadas.length || ocupado !== null} onClick={() => { setDatasSelecionadas([]); setCompras(null); setDatasDaCompra([]); }}>Limpar seleção</button>
        </div>
        <p className="mb-2 text-sm text-muted-foreground">Abra um dia para ver o briefing e o cardápio. Marque as caixas para trabalhar com várias datas.</p>
        <div className="grid grid-cols-7 gap-1 sm:gap-2">
          {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((dia) => <div key={dia} className="text-center text-xs font-medium text-muted-foreground">{dia}</div>)}
          {Array.from({ length: primeiroDia }, (_, i) => <span key={i} aria-hidden="true" />)}
          {dias.map((data) => {
            const marcado = datasSelecionadas.includes(data);
            return (
              <div key={data} className={`flex min-h-14 flex-col items-center justify-between rounded-lg border p-1 sm:min-h-20 sm:flex-row sm:items-start sm:p-2 ${marcado ? "border-primary bg-primary/10" : "bg-background"}`}
                onDoubleClick={(e) => {
                  if (e.target instanceof Element && !e.target.closest("input,a")) navegar(linkDia(data));
                }}>
                <Link href={linkDia(data)} aria-label={`Abrir briefing e cardápio de ${rotuloData(data)}`} className="rounded px-1 text-base font-semibold text-primary hover:underline">
                  {Number(data.slice(-2))}
                </Link>
                <input type="checkbox" aria-label={`Selecionar ${rotuloData(data)}`} checked={marcado} disabled={ocupado !== null} onChange={() => selecionarData(data)} className="h-4 w-4" />
              </div>
            );
          })}
        </div>
      </Card>

      <Card
        titulo={datasDaCompra.length ? "Compras das datas selecionadas" : "Compras do mês"}
        descricao="Necessidade = receita × hóspedes. Compra = necessidade + segurança − estoque − pedidos em aberto; embalagem arredonda para cima."
        acoes={<button type="button" className={botaoClass} disabled={ocupado !== null} onClick={() => void carregarCompras()}>{ocupado === "compras" ? "Calculando…" : <><RefreshCw className="mr-1 inline h-4 w-4" />Calcular compras</>}</button>}
      >
        {compras ? (
          <>
            {datasDaCompra.length ? (
              <div className="mb-4 space-y-2 rounded-lg border p-3">
                <p className="text-sm font-medium">{datasDaCompra.map(rotuloData).join(" · ")}</p>
                {compras.diasPendentes?.length ? <p className="text-sm text-amber-800">Complete cardápio e briefing em {compras.diasPendentes.map(rotuloData).join(", ")}.</p> : null}
                {compras.servicosPendentes?.length ? <ul className="list-disc pl-5 text-sm text-amber-800">{compras.servicosPendentes.map((item) => <li key={item}>{item}</li>)}</ul> : null}
                {itensComprar.some((item) => !item.insumoId || item.catalogoPendente || !item.unidadeCompativel) ? <p className="text-sm text-amber-800">Vincule os insumos pendentes e confira a unidade do catálogo para gerar a ordem.</p> : null}
                {itensComprar.length > 200 ? <p className="text-sm text-amber-800">Selecione menos dias. Cada ordem aceita até 200 itens.</p> : null}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={botaoPrimarioClass} disabled={!podeCriar || ordemCriada || ocupado !== null} onClick={() => void criarOrdem()}>
                    {ocupado === "ordem" ? "Gerando…" : "Gerar ordem sugerida"}
                  </button>
                  <Link href="/hotelaria/restaurante/compras" className={botaoClass}>Abrir compras</Link>
                </div>
              </div>
            ) : null}
            <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["Necessário", totalNecessario],
                ["Comprar", totalComprar],
                ["Insumos", String(linhasIncluidas.length)],
                ["Sem catálogo", String(linhasIncluidas.filter((item) => item.catalogoPendente).length)],
              ].map(([rotulo, valor]) => (
                <div key={String(rotulo)} className="rounded-lg border bg-muted/20 p-3">
                  <p className="text-xs text-muted-foreground">{rotulo}</p>
                  <p className="text-xl font-semibold tabular-nums">{valor}</p>
                </div>
              ))}
            </div>
            {compras.avisos.length > 0 ? <ul className="mb-3 list-disc rounded border border-amber-200 bg-amber-50 p-3 pl-8 text-sm text-amber-900">{compras.avisos.map((item) => <li key={item}>{item}</li>)}</ul> : null}
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <label className="text-sm">Categoria
                <select className={`${inputClass} ml-2`} value={filtroCategoria} onChange={(evento) => setFiltroCategoria(evento.target.value)}>
                  <option value="">Todas</option>
                  {categoriasDisponiveis.map((categoria) => <option key={categoria} value={categoria}>{categoria}</option>)}
                </select>
              </label>
              <span className="text-sm text-muted-foreground">{excluidos.size ? `${excluidos.size} item(ns) fora da ordem` : "Todos os itens entram na ordem"}</span>
              {excluidos.size ? <button type="button" className={botaoClass} onClick={() => setExcluidos(new Set())}>Restaurar todos</button> : null}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr><th className="p-2">Insumo</th><th className="p-2">Categoria</th><th className="p-2">Un.</th><th className="p-2">Necessário</th><th className="p-2">Estoque</th><th className="p-2">Em pedido</th><th className="p-2">Segurança</th><th className="p-2">Comprar</th><th className="p-2">Média/dia</th><th className="p-2">Semanas</th><th className="p-2">Ações</th></tr>
                </thead>
                <tbody>
                  {compras.porInsumo.length === 0 ? <TabelaVazia colunas={11} mensagem="Sem cardápio + previsão no mês. Gere briefings e cardápios primeiro." /> : linhasVisiveis.map((item) => {
                    const chave = chaveItem(item);
                    const excluido = excluidos.has(chave);
                    const podePontual = Boolean(item.insumoId && !item.catalogoPendente && item.unidadeCompativel && !corteProteinaPendente(item) && item.comprar > 0);
                    return (
                    <tr key={chave} className={`border-t align-top ${excluido ? "opacity-50" : ""}`}>
                      <td className="p-2 font-medium">
                        {item.insumoNome}{item.catalogoPendente ? <span className="ml-1 text-xs text-amber-700">(sem catálogo)</span> : null}
                        {item.comprados ? <span className="block text-xs text-muted-foreground">{formatarQuantidadeCompra(item.comprados, item.unidade)} de comprados</span> : null}
                        {excluido ? <span className="ml-1 text-xs font-semibold text-destructive">fora da ordem</span> : null}
                      </td>
                      <td className="p-2 text-xs">{item.categoria ?? "—"}{item.subcategoria ? <span className="block text-muted-foreground">{item.subcategoria}</span> : null}{corteProteinaPendente(item) ? <Link className="mt-1 block text-xs font-medium text-amber-700 underline" href="/hotelaria/restaurante/ingredientes">Definir tipo/corte no cadastro</Link> : null}</td>
                      <td className="p-2">{item.unidade}{item.insumoId && !item.unidadeCompativel ? <span className="ml-1 text-xs text-amber-700">(conferir unidade)</span> : null}</td>
                      <td className="p-2 tabular-nums">{formatarQuantidadeCompra(item.necessario, item.unidade)}</td>
                      <td className="p-2 tabular-nums">{formatarQuantidadeCompra(item.estoque, item.unidade)}</td>
                      <td className="p-2 tabular-nums">{formatarQuantidadeCompra(item.pedidosEmAberto, item.unidade)}</td>
                      <td className="p-2 tabular-nums">{formatarQuantidadeCompra(item.estoqueSeguranca, item.unidade)}</td>
                      <td className="p-2 font-semibold tabular-nums">{formatarQuantidadeCompra(item.comprar, item.unidade)}</td>
                      <td className="p-2 tabular-nums">{formatarQuantidadeCompra(item.mediaDiaria, item.unidade)}</td>
                      <td className="p-2 text-xs text-muted-foreground">{item.porSemana.map((semana) => `${semana.semana}: ${formatarQuantidadeCompra(semana.quantidade, item.unidade)}`).join(" · ")}</td>
                      <td className="p-2">
                        <div className="flex flex-col gap-1">
                          <button type="button" className={`${botaoClass} text-xs`} onClick={() => setExcluidos((atual) => {
                            const proximo = new Set(atual);
                            if (proximo.has(chave)) proximo.delete(chave);
                            else proximo.add(chave);
                            return proximo;
                          })}>
                            {excluido ? "Restaurar" : "Excluir"}
                          </button>
                          <button type="button" className={`${botaoClass} text-xs`} disabled={!podePontual || ocupado !== null} onClick={() => void comprarSoEste(item)}>
                            {ocupado === "pontual" ? "…" : "Comprar só este"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );})}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{compras.metodo}</p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Escolha o mês, gere briefings e cardápios e clique em “Calcular compras”.</p>
        )}
      </Card>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { rotulo: "Mês", valor: mes, icone: CalendarRange },
          { rotulo: "Hóspedes previstos", valor: totalPessoas ? String(totalPessoas) : "—", icone: Users },
          { rotulo: "Matrizes confirmadas", valor: String(matrizes.filter((matriz) => matriz.finalidadeConfirmada).length), icone: ClipboardList },
          { rotulo: "Compras do mês", valor: compras ? compras.porInsumo.length + " insumo(s)" : "—", icone: Package },
        ].map((item) => {
          const Icone = item.icone;
          return (
            <div key={item.rotulo} className="rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between text-sm text-muted-foreground"><span>{item.rotulo}</span><Icone className="h-5 w-5 text-primary" /></div>
              <p className="mt-2 text-2xl font-semibold tabular-nums">{item.valor}</p>
            </div>
          );
        })}
      </section>

      <Card titulo="1. Previsão de hóspedes do mês" descricao="O total é distribuído por dia com peso maior em sexta/sábado/domingo. A previsão não sobrescreve a presença real já lançada.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          
          <Campo label="Adultos no mês"><input type="number" min={0} className={inputClass} value={adultos} onChange={(e) => setAdultos(e.target.value)} placeholder="0" /></Campo>
          <Campo label="Crianças no mês"><input type="number" min={0} className={inputClass} value={criancas} onChange={(e) => setCriancas(e.target.value)} placeholder="0" /></Campo>
          <Campo label="UH no mês (opcional)"><input type="number" min={0} className={inputClass} value={uh} onChange={(e) => setUh(e.target.value)} placeholder="—" /></Campo>
          <Campo label="Fator fim de semana"><input type="number" min={1} max={3} step="0.05" className={inputClass} value={fator} onChange={(e) => setFator(e.target.value)} /></Campo>
          <div className="flex items-end">
            <button type="button" className={botaoPrimarioClass} disabled={ocupado !== null} onClick={() => void salvarPrevisao()}>
              {ocupado === "previsao" ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : null} Salvar previsão
            </button>
          </div>
        </div>
      </Card>

      <Card titulo="Onde alimentar cada dado" descricao="Atalhos para os cadastros que este planejamento usa. Sem o dado, o cálculo fica pendente de propósito.">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { href: "/hotelaria/restaurante/configuracoes", titulo: "Adesão, equivalência e metas", desc: "Parâmetros por serviço (café, almoço, jantar) e metas de sobra." },
            { href: "/hotelaria/restaurante/receitas/importar", titulo: "Fichas por PDF", desc: "Lê a receita e cria a ficha pendente para revisão." },
            { href: "/hotelaria/restaurante/receitas", titulo: "Fichas técnicas", desc: "Ingredientes, rendimento, modo de preparo e validação." },
            { href: "/hotelaria/restaurante/cardapios-matriz", titulo: "Matrizes semanais", desc: "Uma matriz por serviço; duplique almoço → jantar quando forem iguais." },
            { href: "/hotelaria/restaurante/estoque", titulo: "Estoque por posição", desc: "Saldos reais que serão descontados das compras." },
            { href: "/hotelaria/restaurante/sobras", titulo: "Sobras e desperdícios", desc: "Registro que alimenta a revisão da demanda." },
            { href: "/hotelaria/restaurante/revisao-demanda", titulo: "Revisão de demanda", desc: "Sobras → sugestão de ajuste por serviço." },
            { href: "/hotelaria/restaurante/ocupacao", titulo: "Ocupação diária", desc: "Presença real; a previsão mensal fica separada." },
            { href: "/hotelaria/restaurante/escalas", titulo: "Escalas e equipe", desc: "Equipe disponível e extras para a produção." },
          ].map((item) => (
            <Link key={item.href} href={item.href} className="rounded-lg border p-3 transition hover:border-primary/50">
              <p className="text-sm font-medium">{item.titulo}</p>
              <p className="mt-1 text-xs text-muted-foreground">{item.desc}</p>
            </Link>
          ))}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card titulo="2. Briefings do mês" descricao="Gera a previsão de cada serviço a partir da ocupação/previsão e dos parâmetros de adesão. Não sobrescreve briefing existente.">
          <button type="button" className={botaoPrimarioClass} disabled={ocupado !== null} onClick={() => void gerarBriefings()}>
            {ocupado === "briefings" ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : null} Gerar briefings do mês
          </button>
          <p className="mt-2 text-xs text-muted-foreground">Serviços sem adesão parametrizada ficam pendentes e não geram número.</p>
        </Card>
        <Card
          titulo="3. Cardápios semanais por serviço"
          descricao="Cada serviço tem sua matriz semanal. O sistema repete o dia da semana da matriz em todos os dias do mês; dias já existentes são preservados."
          acoes={<button type="button" className={botaoPrimarioClass} disabled={ocupado !== null} onClick={() => void gerarTodos()}>{ocupado === "cardapios" ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : null} Gerar todos os serviços</button>}
        >
          <div className="space-y-2">
            {SERVICOS_PLANEJADOS.map((servico) => {
              const opcoes = matrizes.filter((matriz) => matriz.finalidadeConfirmada && matriz.servico === servico.chave);
              return (
                <div key={servico.chave} className="grid items-end gap-2 rounded-lg border p-2 sm:grid-cols-[140px_1fr_auto]">
                  <p className="text-sm font-medium">{servico.rotulo}</p>
                  <select
                    className={inputClass}
                    value={selecao[servico.chave] ?? ""}
                    onChange={(evento) => setSelecao((atual) => ({ ...atual, [servico.chave]: evento.target.value }))}
                  >
                    {opcoes.length === 0 ? <option value="">Sem matriz confirmada</option> : opcoes.map((matriz) => (
                      <option key={matriz.id} value={matriz.id}>{matriz.nome} · {matriz.resumo.vinculados}/{matriz.resumo.itens} fichas</option>
                    ))}
                  </select>
                  <button type="button" className={botaoClass} disabled={ocupado !== null || !selecao[servico.chave]} onClick={() => void gerarCardapiosServico(servico.chave, servico.rotulo)}>
                    {ocupado === `cardapios-${servico.chave}` ? "Gerando…" : "Gerar serviço"}
                  </button>
                </div>
              );
            })}
          </div>
          {SERVICOS_PLANEJADOS.some((servico) => !matrizes.some((matriz) => matriz.finalidadeConfirmada && matriz.servico === servico.chave)) ? (
            <p className="mt-2 text-xs text-amber-700">
              Falta matriz confirmada para algum serviço. Use “Matriz semanal importada” para confirmar ou duplicar a matriz para outro serviço.
            </p>
          ) : null}
        </Card>
      </div>

    </AbPage>
  );
}
