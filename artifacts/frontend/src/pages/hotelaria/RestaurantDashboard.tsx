import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { Activity, AlertTriangle, Banknote, ChefHat, Package, RefreshCw, Users, UtensilsCrossed } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth, type CardapioServico } from "@/lib/ab/client";
import { abFetch, formatarDataBR, formatarMoeda, formatarNumero, hojeISO, mensagemApi } from "@/lib/ab/http";
import ServicoDialog from "./ab/ServicoDialog";
import RestaurantModulesNav from "./RestaurantModulesNav";
import { useServicosRefeicao, nomeRefeicao } from "@/lib/ab/servicos";

type DemandaServico = {
  servico: CardapioServico;
  fonte: "confirmada" | "calculada" | "parametro_pendente" | "sem_ocupacao";
  pessoasReais: number | null;
  adultosEquivalentes: number | null;
  atendimentosPrevistos: number | null;
  confirmado: boolean;
  dataReferencia?: string;
  cardapios?: number;
  pendenciasFicha?: number;
  equivalentesConfirmados?: number | null;
};

type Dashboard = {
  data: string;
  ocupacao: { adultos: number | null; criancas: number | null; uh: number | null; chegadas: number | null; saidas: number | null; funcionarios: number | null; eventos: number | null; hospedes: number } | null;
  demandaPorServico: DemandaServico[];
  estoque: { valor: number; insumosComSaldo: number; insumosSemPreco: number; fonte: string };
  compras: { abertas: number; aprovadas: number; aguardandoEntrega: number; recebimentosMes: number; valorEstimadoMes: number; previstasValor: number };
  cmv: { valorMes: number | null; meta: number | null; percentual: number | null; motivoPercentual: string; custoPorRefeicao: number | null; custoPorHospedeDia: number | null; custoPorColaborador: number | null; serie: Array<{ data: string; valor: number }> };
  financeiro: {
    receitaAtribuida: number | null;
    motivoReceita: string | null;
    pessoasDia: number;
    despesas: number;
    extras: number;
    resultadoOperacional: number | null;
    margemOperacional: number | null;
    metodo: string;
    fonte: string;
  };
  capacidade: { equipamentosAtivos: number; comCapacidadePorCiclo: number; tipos: string[]; utilizacao: number | null; motivoUtilizacao: string | null };
  producao: { ordens: number; planejadas: number; emAndamento: number; concluidas: number; cardapios: number; pratos: number; pratosSemFicha: number };
  desperdicio: { kg14: number; custo14: number; serie: Array<{ data: string; kg: number }> };
  equipe: { escaladosHoje: number; necessidade: number | null; deficit: number | null; extrasNecessarios: number | null; custoPrevistoExtras: number | null; baseServico: string | null; motivo: string | null };
  extrasHoje: { previstas: number; custo: number };
  series: {
    ocupacao: Array<{ data: string; hospedes: number | null; uh: number | null }>;
    demanda: Array<{ data: string; atendimentos: number; diasComPrevisao: number }>;
    comprasCategoria: Array<{ categoria: string; valor: number }>;
  };
  indicadoresIndisponiveis: string[];
};

const ROTULOS_SERVICO: Record<string, string> = {
  cafe_manha: "Café da manhã",
  lanche_manha: "Lanche da manhã",
  almoco: "Almoço",
  lanche_tarde: "Lanche da tarde",
  jantar: "Jantar",
  refeitorio: "Refeitório",
  evento: "Eventos",
  outro: "Outro",
};

function Barra({ valores, rotulo }: { valores: number[]; rotulo: string }) {
  const maximo = Math.max(1, ...valores);
  return (
    <div className="flex h-24 items-end gap-1" role="img" aria-label={rotulo}>
      {valores.map((valor, indice) => (
        <div
          key={indice}
          title={String(valor)}
          className="min-w-0 flex-1 rounded-t bg-primary/70"
          style={{ height: `${Math.max(2, (valor / maximo) * 100)}%` }}
        />
      ))}
    </div>
  );
}

export default function RestaurantDashboard() {
  const [data, setData] = useState(hojeISO());
  const [gestao, setGestao] = useState(false);
  return <PainelRestaurante key={gestao ? "gestao" : data} data={data} setData={setData} gestao={gestao} setGestao={setGestao} />;
}

function PainelRestaurante({ data, setData, gestao, setGestao }: {
  data: string;
  setData: (data: string) => void;
  gestao: boolean;
  setGestao: (gestao: boolean) => void;
}) {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);
  const { servicos: refeicoes } = useServicosRefeicao(auth);
  const [servicoAberto, setServicoAberto] = useState<DemandaServico | null>(null);
  const [dados, setDados] = useState<Dashboard | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [recalculo, setRecalculo] = useState<"idle" | "rodando" | "ok">("idle");

  async function carregar() {
    if (!auth.token || !auth.tenantId) return;
    setCarregando(true);
    setErro(null);
    try {
      setDados(await abFetch<Dashboard>(auth, gestao ? "/dashboard" : `/dashboard?data=${encodeURIComponent(data)}`));
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId, data, gestao]);

  async function recalcularAlertas() {
    setRecalculo("rodando");
    setErro(null);
    try {
      await abFetch(auth, "/alertas/recalcular", { method: "POST", body: "{}" });
      setRecalculo("ok");
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
      setRecalculo("idle");
    }
  }

  const ocupacao = dados?.ocupacao;
  const financeiro = dados?.financeiro;
  const totalAtendimentos = dados?.demandaPorServico.reduce((soma, item) => soma + (item.atendimentosPrevistos ?? 0), 0) ?? null;
  const pessoasHoje = ocupacao ? (ocupacao.adultos ?? 0) + (ocupacao.criancas ?? 0) : null;
  // Base de produção = adultos equivalentes do almoço: é o número que
  // dimensiona a cozinha (criança consome fração do adulto).
  const baseProducao = dados?.demandaPorServico.find((item) => item.servico === "almoco")?.adultosEquivalentes ?? null;
  const ocupacaoSerie = dados?.series.ocupacao.map((item) => item.hospedes ?? 0) ?? [];
  const demandaSerie = dados?.series.demanda.map((item) => item.atendimentos) ?? [];
  const desperdicioSerie = dados?.desperdicio.serie.map((item) => item.kg) ?? [];

  const kpis = [
    {
      titulo: "Pessoas presentes hoje",
      valor: pessoasHoje === null ? "Não informado" : formatarNumero(pessoasHoje),
      detalhe: ocupacao
        ? `${ocupacao.adultos === null ? "adultos não lançados" : `${formatarNumero(ocupacao.adultos)} adultos`} · ${ocupacao.criancas === null ? "crianças não lançadas" : `${formatarNumero(ocupacao.criancas)} crianças`} · ${ocupacao.uh === null ? "UH não lançadas" : `${formatarNumero(ocupacao.uh)} UH`}`
        : "Lance a ocupação para calcular",
      icone: Users,
      href: "/hotelaria/restaurante/ocupacao",
    },
    {
      titulo: "Base de produção (almoço)",
      valor: baseProducao === null ? "Sem cálculo" : formatarNumero(baseProducao, 1),
      detalhe: baseProducao === null
        ? "Falta ocupação ou equivalência infantil nos parâmetros"
        : "Adultos equivalentes: adultos + crianças × equivalência. É o que dimensiona a cozinha",
      icone: UtensilsCrossed,
      href: "/hotelaria/restaurante/demanda",
    },
    {
      titulo: "Atendimentos previstos hoje",
      valor: totalAtendimentos === null ? "Sem previsão" : formatarNumero(totalAtendimentos),
      detalhe: "Soma dos serviços com demanda confirmada ou calculada",
      icone: UtensilsCrossed,
      href: "/hotelaria/restaurante/demanda",
    },
    {
      titulo: "Valor de estoque (insumos)",
      valor: dados && dados.estoque.valor === 0 && dados.estoque.insumosComSaldo === 0
        ? "Sem saldo apurado"
        : formatarMoeda(dados?.estoque.valor ?? null),
      detalhe: dados?.estoque.insumosSemPreco ? `${dados.estoque.insumosSemPreco} insumo(s) sem preço` : `${formatarNumero(dados?.estoque.insumosComSaldo ?? 0)} insumo(s) com saldo`,
      icone: Package,
      href: "/hotelaria/restaurante/estoque",
    },
    {
      titulo: "CMV do mês",
      valor: dados?.cmv.valorMes === null || dados?.cmv.valorMes === undefined
        ? "Não apurado"
        : dados.cmv.valorMes === 0 && dados.cmv.percentual === null
          ? "Sem consumo apurado"
          : formatarMoeda(dados.cmv.valorMes),
      detalhe: dados?.cmv.percentual === null ? dados?.cmv.motivoPercentual ?? "Requer avaliações de estoque" : `${dados?.cmv.percentual}% da receita`,
      icone: Banknote,
      href: "/hotelaria/restaurante/cmv",
    },
    {
      titulo: "Desperdício (14 dias)",
      valor: `${formatarNumero(dados?.desperdicio.kg14 ?? null, 2)} kg`,
      detalhe: "Sobras registradas no período",
      icone: Activity,
      href: "/hotelaria/restaurante/desperdicios",
    },
    {
      titulo: "Produção de hoje",
      valor: formatarNumero(dados?.producao.ordens ?? 0),
      detalhe: `${formatarNumero(dados?.producao.emAndamento ?? 0)} em andamento · ${formatarNumero(dados?.producao.concluidas ?? 0)} concluída(s)`,
      icone: ChefHat,
      href: "/hotelaria/restaurante/producao",
    },
    {
      titulo: "Compras em aberto",
      valor: formatarNumero((dados?.compras.abertas ?? 0) + (dados?.compras.aprovadas ?? 0)),
      detalhe: `${formatarNumero(dados?.compras.aguardandoEntrega ?? 0)} aguardando entrega`,
      icone: AlertTriangle,
      href: "/hotelaria/restaurante/compras",
    },
    {
      titulo: "Colaboradores escalados",
      valor: formatarNumero(dados?.equipe.escaladosHoje ?? 0),
      detalhe: dados?.equipe.necessidade === null || dados === null
        ? "Necessidade depende de produtividade por função"
        : `${dados.equipe.necessidade} necessários · déficit ${dados.equipe.deficit ?? 0}`,
      icone: Users,
      href: "/hotelaria/restaurante/escalas",
    },
    {
      titulo: "Receita atribuída (mês)",
      valor: financeiro?.receitaAtribuida === null || financeiro?.receitaAtribuida === undefined
        ? "Não apurada"
        : formatarMoeda(financeiro.receitaAtribuida),
      detalhe: financeiro?.receitaAtribuida === null || financeiro === undefined
        ? "Parcela de alimentação por pensionamento"
        : `${formatarNumero(financeiro.pessoasDia ?? 0)} pessoas-dia no mês`,
      icone: Banknote,
      href: "/hotelaria/restaurante/lucratividade",
    },
    {
      titulo: "Resultado operacional (mês)",
      valor: financeiro?.resultadoOperacional === null || financeiro?.resultadoOperacional === undefined
        ? "Não apurado"
        : formatarMoeda(financeiro.resultadoOperacional),
      detalhe: financeiro?.margemOperacional === null || financeiro === undefined
        ? "Requer receita e CMV apurados"
        : `Margem ${formatarNumero(financeiro.margemOperacional, 2)}%`,
      icone: Activity,
      href: "/hotelaria/restaurante/lucratividade",
    },
    {
      titulo: "Compras previstas (sugeridas)",
      valor: formatarMoeda(dados?.compras.previstasValor ?? null),
      detalhe: "Valor estimado das ordens ainda não aprovadas",
      icone: Package,
      href: "/hotelaria/restaurante/compras",
    },
  ];

  return (
    <main className="w-full min-w-0 space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Hotelaria · Alimentos e bebidas</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{gestao ? "Visão gerencial do restaurante" : "Operação do dia"}</h1>
          <p className="text-sm text-muted-foreground">
            {dados ? `Dados operacionais de ${formatarDataBR(dados.data)}. Indicadores sem base aparecem como “não apurado”.` : "Carregando indicadores operacionais."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {gestao ? <button type="button" onClick={() => void recalcularAlertas()} disabled={recalculo === "rodando"} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-muted disabled:opacity-60">
            <AlertTriangle className="h-4 w-4" /> {recalculo === "rodando" ? "Recalculando..." : recalculo === "ok" ? "Alertas atualizados" : "Recalcular alertas"}
          </button> : null}
          <button type="button" onClick={() => void carregar()} disabled={carregando} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-muted disabled:opacity-60">
            <RefreshCw className={`h-4 w-4 ${carregando ? "animate-spin" : ""}`} /> Atualizar
          </button>
        </div>
      </header>

      <RestaurantModulesNav />
      <div className="flex flex-wrap items-center gap-2 border-b pb-3">
        <button type="button" aria-pressed={!gestao} onClick={() => setGestao(false)} className={`rounded-md border px-3 py-2 text-sm ${!gestao ? "bg-primary text-primary-foreground" : "bg-card"}`}>Operação do dia</button>
        <button type="button" aria-pressed={gestao} onClick={() => setGestao(true)} className={`rounded-md border px-3 py-2 text-sm ${gestao ? "bg-primary text-primary-foreground" : "bg-card"}`}>Visão gerencial</button>
        {!gestao ? <>
          <label className="flex items-center gap-2 text-sm">Data da operação
            <input type="date" value={data} className="rounded-md border bg-card px-2 py-1" onChange={(e) => {
              if (e.target.value && e.target.validity.valid) setData(e.target.value);
            }} />
          </label>
          <Link className="rounded-md border bg-card px-3 py-2 text-sm" href={`/hotelaria/restaurante/planejamento-mensal?mes=${data.slice(0, 7)}&dia=${data}`}>Selecionar dias para compras e impressão</Link>
          <Link className="rounded-md border bg-card px-3 py-2 text-sm" href={`/hotelaria/restaurante/briffing/imprimir?data=${data}&origem=operacao`}>Fichas de produção do dia</Link>
        </> : null}
      </div>

      {!tenantId || !token ? <p role="status" className="rounded-lg border p-3 text-sm text-muted-foreground">Aguardando contexto de acesso ao hotel.</p> : null}
      {erro && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-800 dark:text-red-300">{erro}</p>}

      {dados && servicoAberto ? <ServicoDialog key={`${dados.data}:${servicoAberto.servico}`} auth={auth}
        data={dados.data} servico={servicoAberto.servico}
        rotulo={refeicoes.find((item) => item.chave === servicoAberto.servico)?.rotulo ?? ROTULOS_SERVICO[servicoAberto.servico]}
        previsto={servicoAberto.atendimentosPrevistos}
        ocupacaoReferencia={servicoAberto.pessoasReais} dataReferencia={servicoAberto.dataReferencia}
        equivalentesPrevistos={servicoAberto.equivalentesConfirmados ?? null}
        fechar={() => setServicoAberto(null)} aoSalvar={() => void carregar()} /> : null}
      {!gestao && dados ? (
        <section aria-label="Serviços do dia" className="rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-semibold">Serviços do dia</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Público previsto, base de produção e pendência de cada refeição. A cozinha começa por aqui.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {dados.producao.pratosSemFicha > 0 ? (
                <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs text-amber-800 dark:text-amber-200">
                  {formatarNumero(dados.producao.pratosSemFicha)} prato(s) sem ficha
                </span>
              ) : null}
              <Link href="/hotelaria/restaurante/demanda" className="rounded-lg border px-3 py-1.5 hover:bg-muted">Ajustar previsão</Link>
            </div>
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {dados.demandaPorServico.map((item) => {
              const semDados = item.pessoasReais === null && item.atendimentosPrevistos === null;
              return (
                <button type="button" key={item.servico} onClick={() => setServicoAberto(item)}
                  className="rounded-lg border p-3 text-left transition hover:border-primary hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium">{ROTULOS_SERVICO[item.servico] ?? nomeRefeicao(refeicoes, item.servico)}</p>
                    <span className={`rounded-full px-2 py-0.5 text-xs ${
                      item.fonte === "confirmada"
                        ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                        : item.fonte === "calculada"
                          ? "bg-sky-500/10 text-sky-800 dark:text-sky-300"
                          : semDados
                            ? "bg-muted text-muted-foreground"
                            : "bg-amber-500/10 text-amber-800 dark:text-amber-300"
                    }`}>
                      {item.fonte === "confirmada" ? "confirmada" : item.fonte === "calculada" ? "calculada" : item.fonte === "parametro_pendente" ? "parâmetro pendente" : "sem ocupação"}
                    </span>
                  </div>
                  <dl className="mt-2 grid grid-cols-2 gap-1 text-sm">
                    <div>
                      <dt className="text-xs text-muted-foreground">Ocupação de referência{item.dataReferencia ? ` · ${formatarDataBR(item.dataReferencia)}` : ""}</dt>
                      <dd className="tabular-nums">{item.pessoasReais === null ? "—" : formatarNumero(item.pessoasReais)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Adultos equivalentes · referência</dt>
                      <dd className="tabular-nums">{item.adultosEquivalentes === null ? "—" : formatarNumero(item.adultosEquivalentes, 1)}</dd>
                    </div>
                  </dl>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {item.atendimentosPrevistos === null
                      ? "Sem atendimentos previstos"
                      : `${formatarNumero(item.atendimentosPrevistos)} atendimento(s) previsto(s)`}
                    {item.confirmado ? " · previsão confirmada" : ""}
                  </p>
                  {item.cardapios !== undefined ? <p className="mt-1 text-xs text-muted-foreground">
                    {item.cardapios ? `${item.cardapios} cardápio(s) na data` : "Sem cardápio aplicado"}
                    {item.pendenciasFicha ? ` · ${item.pendenciasFicha} ficha(s) pendente(s)` : ""}
                  </p> : null}
                  <span className="mt-2 block text-sm font-semibold text-primary">Abrir e editar serviço →</span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {gestao ? <>
      <section aria-label="Indicadores" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => {
          const Icone = kpi.icone;
          return (
            <Link key={kpi.titulo} href={kpi.href} className="rounded-xl border bg-card p-4 transition hover:border-primary/50">
              <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                <span>{kpi.titulo}</span>
                <Icone className="h-5 w-5 text-primary" />
              </div>
              <p className="mt-3 text-2xl font-semibold tabular-nums">{carregando && !dados ? "…" : kpi.valor}</p>
              <p className="mt-1 text-xs text-muted-foreground">{kpi.detalhe}</p>
            </Link>
          );
        })}
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border bg-card p-5">
          <h2 className="font-semibold">Evolução da ocupação (14 dias)</h2>
          <p className="mt-1 text-sm text-muted-foreground">Hóspedes presentes por dia; linha vazia no dia sem ocupação lançada.</p>
          <div className="mt-4"><Barra valores={ocupacaoSerie} rotulo="Hóspedes por dia nos últimos 14 dias" /></div>
          <div className="mt-3 space-y-1">
            {(dados?.demandaPorServico ?? []).map((item) => (
              <div key={item.servico} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
                <span className="font-medium">{nomeRefeicao(refeicoes, item.servico)}</span>
                <span className="tabular-nums">
                  {item.atendimentosPrevistos === null ? "Não calculado" : `${formatarNumero(item.atendimentosPrevistos)} atendimentos`}
                  <span className="ml-2 text-xs text-muted-foreground">
                    {item.fonte === "confirmada" ? "confirmado" : item.fonte === "calculada" ? "calculado" : item.fonte === "parametro_pendente" ? "adesão não parametrizada" : "sem ocupação"}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border bg-card p-5">
            <h2 className="font-semibold">Demanda e produção</h2>
            <p className="mt-1 text-sm text-muted-foreground">Atendimentos previstos por dia nos últimos 14 dias.</p>
            <div className="mt-4"><Barra valores={demandaSerie} rotulo="Atendimentos previstos por dia" /></div>
            <p className="mt-2 text-xs text-muted-foreground">Cardápios de hoje: {formatarNumero(dados?.producao.cardapios ?? 0)} · pratos: {formatarNumero(dados?.producao.pratos ?? 0)} · sem ficha válida: {formatarNumero(dados?.producao.pratosSemFicha ?? 0)}.</p>
          </div>
          <div className="rounded-xl border bg-card p-5">
            <h2 className="font-semibold">Desperdício (14 dias)</h2>
            <div className="mt-4"><Barra valores={desperdicioSerie} rotulo="Quilos de sobra por dia" /></div>
            <p className="mt-2 text-xs text-muted-foreground">Total: {formatarNumero(dados?.desperdicio.kg14 ?? null, 2)} kg. Cada barra é o peso registrado no dia.</p>
          </div>
        </div>
      </section>

      {dados ? (
        <section className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border bg-card p-5">
            <h2 className="font-semibold">Resultado do mês</h2>
            <p className="mt-1 text-sm text-muted-foreground">{dados.financeiro.metodo}</p>
            <dl className="mt-3 space-y-2 text-sm">
              {[
                ["Receita atribuída", dados.financeiro.receitaAtribuida],
                ["CMV realizado", dados.cmv.valorMes],
                ["Despesas operacionais", dados.financeiro.despesas],
                ["Extras", dados.financeiro.extras],
                ["Resultado operacional", dados.financeiro.resultadoOperacional],
              ].map(([rotulo, valor]) => (
                <div key={String(rotulo)} className="flex items-center justify-between gap-3 border-b pb-2 last:border-0">
                  <dt>{rotulo}</dt>
                  <dd className="font-medium tabular-nums">
                    {typeof valor === "number" ? formatarMoeda(valor) : "Não apurado"}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-xs text-muted-foreground">Fonte: {dados.financeiro.fonte}.</p>
            {dados.financeiro.motivoReceita ? <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{dados.financeiro.motivoReceita}</p> : null}
          </div>
          <div className="rounded-xl border bg-card p-5">
            <h2 className="font-semibold">Compras por categoria (mês)</h2>
            <p className="mt-1 text-sm text-muted-foreground">Valor recebido e aprovado, agrupado pela categoria do insumo.</p>
            {dados.series.comprasCategoria.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">Nenhum recebimento aprovado no mês.</p>
            ) : (
              <ul className="mt-3 space-y-2 text-sm">
                {dados.series.comprasCategoria.map((item) => {
                  const maximo = Math.max(1, ...dados.series.comprasCategoria.map((linha) => linha.valor));
                  return (
                    <li key={item.categoria}>
                      <div className="flex items-center justify-between gap-3">
                        <span>{item.categoria}</span>
                        <span className="tabular-nums">{formatarMoeda(item.valor)}</span>
                      </div>
                      <div className="mt-1 h-2 rounded bg-muted">
                        <div className="h-2 rounded bg-primary/70" style={{ width: `${(item.valor / maximo) * 100}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mt-4 grid gap-2 sm:grid-cols-3">
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">Equipamentos ativos</p>
                <p className="text-lg font-semibold tabular-nums">{dados.capacidade.equipamentosAtivos}</p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">Com capacidade por ciclo</p>
                <p className="text-lg font-semibold tabular-nums">{dados.capacidade.comCapacidadePorCiclo}</p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">Extras hoje</p>
                <p className="text-lg font-semibold tabular-nums">{dados.extrasHoje.previstas} · {formatarMoeda(dados.extrasHoje.custo)}</p>
              </div>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{dados.capacidade.motivoUtilizacao}</p>
          </div>
        </section>
      ) : null}

      {dados && dados.indicadoresIndisponiveis.length > 0 && (
        <section className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-5 text-sm">
          <h2 className="font-semibold">Indicadores que ainda dependem de configuração</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
            {dados.indicadoresIndisponiveis.map((item) => <li key={item}>{item}</li>)}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/hotelaria/restaurante/configuracoes" className="rounded-md border bg-background px-3 py-2 text-sm hover:bg-muted">Configurar parâmetros</Link>
            <Link href="/hotelaria/restaurante/estoque" className="rounded-md border bg-background px-3 py-2 text-sm hover:bg-muted">Registrar avaliação de estoque</Link>
          </div>
        </section>
      )}
      </> : null}
    </main>
  );
}
