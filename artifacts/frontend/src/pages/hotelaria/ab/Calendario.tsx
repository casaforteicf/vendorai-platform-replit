import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import {
  criarCotacao,
  listarFornecedores,
  listarNecessidadesPlanejamento,
  type AbAuth,
  type CardapioServico,
  type Fornecedor,
  type NecessidadePlanejamento,
} from "@/lib/ab/client";
import { abFetch, formatarDataBR, formatarNumero, mensagemApi } from "@/lib/ab/http";
import { hojeISO } from "@/lib/ab/datas";
import { useServicosRefeicao } from "@/lib/ab/servicos";
import { AbPage } from "@/components/ab/AbPage";
import { Button } from "@/components/ui/button";
import ServicoDialog from "@/pages/hotelaria/ab/ServicoDialog";

type Celula = { menu: string | null; pessoas: number | null; equivalentes: number | null };
type Dia = { data: string; servicos: Record<string, Celula>; ocupacao?: { adultos: number | null; criancas: number | null } | null };
type Resposta = { inicio: string; dias: number; days: Dia[] };

const HORARIOS_PADRAO: Record<string, string> = {
  cafe_manha: "07:00",
  lanche_manha: "11:00",
  almoco: "11:30",
  lanche_tarde: "17:00",
  jantar: "19:30",
  refeitorio: "11:00",
  refeitorio_noite: "20:00",
  evento: "Conforme programação",
};

function segundaISO(base: Date) {
  const d = new Date(base);
  const diff = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}

function formatarDia(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`);
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", weekday: "short", timeZone: "UTC" }).format(d);
}

function somarDias(iso: string, dias: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export default function Calendario() {
  const { user, token } = useAuth();
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId: user?.tenantId ?? "" }), [token, user?.tenantId]);
  const [selectedDay, setSelectedDay] = useState(() => hojeISO());
  const [inicio, setInicio] = useState(() => segundaISO(new Date(`${hojeISO()}T12:00:00`)));
  const { servicos: servicosConfigurados } = useServicosRefeicao(auth);
  const [dados, setDados] = useState<Resposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [aberto, setAberto] = useState<{ data: string; servico: CardapioServico; rotulo: string; pessoas: number | null; equivalentes: number | null } | null>(null);
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [orcamentoAberto, setOrcamentoAberto] = useState(false);
  const [necessidades, setNecessidades] = useState<NecessidadePlanejamento[]>([]);
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([]);
  const [comprarSelecionados, setComprarSelecionados] = useState<string[]>([]);
  const [fornecedoresSelecionados, setFornecedoresSelecionados] = useState<string[]>([]);
  const [carregandoOrcamento, setCarregandoOrcamento] = useState(false);
  const [criando, setCriando] = useState(false);
  const [cotacaoCriada, setCotacaoCriada] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      setDados(await abFetch<Resposta>(auth, `/calendario?inicio=${encodeURIComponent(inicio)}&dias=7`));
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId, inicio]);

  function alternarDia(data: string) {
    setSelecionados((atual) => atual.includes(data) ? atual.filter((item) => item !== data) : [...atual, data].sort());
  }

  /**
   * Pedido de orçamento: calcula a necessidade real do período (cardápio ×
   * ficha × previsão − estoque) e cria a cotação. A ORDEM DE COMPRA não nasce
   * aqui — ela só existe depois de receber as respostas e escolher o vencedor
   * em Cotações.
   */
  /**
   * A revisão precisa da seleção explícita. O calendário marca DATAS; a tela de
   * revisão abre os serviços de cada data. Guardamos em sessionStorage para não
   * perder a seleção ao voltar do calendário.
   */
  function revisarSelecao() {
    if (selecionados.length === 0) return;
    window.sessionStorage.setItem("ab:selecao-compra", JSON.stringify({ datas: selecionados }));
    window.location.href = "/hotelaria/restaurante/revisar-selecao";
  }

  async function abrirOrcamento() {
    if (selecionados.length === 0) return;
    setOrcamentoAberto(true);
    setCotacaoCriada(null);
    setCarregandoOrcamento(true);
    setErro(null);
    try {
      const inicioSelecao = selecionados[0]!;
      const fimSelecao = selecionados[selecionados.length - 1]!;
      const [necessidade, lista] = await Promise.all([
        listarNecessidadesPlanejamento(auth, { dataInicio: inicioSelecao, dataFim: fimSelecao }),
        listarFornecedores(auth),
      ]);
      const compraveis = necessidade.necessidades.filter((item) => item.comprar > 0);
      setNecessidades(compraveis);
      setComprarSelecionados(compraveis.map((item) => item.insumoId));
      setFornecedores(lista);
      setFornecedoresSelecionados(lista.map((item) => item.id));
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
      const cotacao = await criarCotacao(auth, {
        dataInicio: selecionados[0]!,
        dataFim: selecionados[selecionados.length - 1]!,
        observacao: `Solicitada pelo calendário — ${selecionados.length} dia(s).`,
        itens: necessidades
          .filter((item) => comprarSelecionados.includes(item.insumoId))
          .map((item) => ({ insumoId: item.insumoId, quantidade: Math.round(item.comprar * 1000) / 1000 })),
        fornecedorIds: fornecedoresSelecionados,
      });
      setCotacaoCriada(cotacao.id);
      setAviso("Orçamento solicitado. Receba as respostas em Cotações e escolha o fornecedor para gerar a ordem de compra.");
      setSelecionados([]);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setCriando(false);
    }
  }

  const diaAtivo = dados?.days.find((dia) => dia.data === selectedDay) ?? null;
  const diasDaSemana = dados?.days ?? [];
  const servicosAtivos = servicosConfigurados.filter((servico) => servico.ativo);
  const pessoasPrevistas = diaAtivo?.ocupacao ? (diaAtivo.ocupacao.adultos ?? 0) + (diaAtivo.ocupacao.criancas ?? 0) : null;
  const servicosComCardapio = servicosAtivos.filter((servico) => Boolean(diaAtivo?.servicos[servico.chave]?.menu)).length;
  const servicosPendentes = Math.max(0, servicosAtivos.length - servicosComCardapio);

  function selecionarDia(data: string) {
    setSelectedDay(data);
    const segunda = segundaISO(new Date(`${data}T12:00:00`));
    if (segunda !== inicio) setInicio(segunda);
  }

  return (
    <AbPage
      titulo="Operação do dia"
      descricao="Acompanhe todos os serviços da data selecionada, abra cada refeição para editar e imprima os briefings."
      erro={erro}
      aviso={aviso}
      carregando={carregando && !dados}
    >
      <div className="mb-3">
        <a href="/hotelaria" aria-label="Voltar ao dashboard da Hotelaria" className="inline-flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-primary hover:bg-primary/5">
          <ArrowLeft className="h-4 w-4" /> Voltar ao dashboard
        </a>
      </div>
      <section className="rounded-xl border bg-card p-4 shadow-sm sm:p-5" aria-label="Selecionar dia da operação">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">Restaurante · operação diária</p>
            <h2 className="mt-1 text-xl font-semibold capitalize">{formatarDataBR(selectedDay)}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {diaAtivo?.ocupacao
                ? `${diaAtivo.ocupacao.adultos ?? 0} adultos · ${diaAtivo.ocupacao.criancas ?? 0} crianças`
                : "Ocupação do dia ainda não lançada"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" aria-label="Dia anterior" onClick={() => selecionarDia(somarDias(selectedDay, -1))}>
              <ChevronLeft className="h-4 w-4" /> Dia anterior
            </Button>
            <input
              type="date"
              value={selectedDay}
              onChange={(evento) => { if (evento.target.value) selecionarDia(evento.target.value); }}
              aria-label="Data da operação"
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            />
            <Button variant="outline" size="sm" onClick={() => selecionarDia(hojeISO())}>Hoje</Button>
            <Button variant="outline" size="sm" onClick={() => selecionarDia(somarDias(selectedDay, 1))}>
              Próximo dia <ChevronRight className="h-4 w-4" />
            </Button>
            <a
              href={`/hotelaria/restaurante/briffing/imprimir?data=${encodeURIComponent(selectedDay)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90"
            >
              Imprimir briefings do dia
            </a>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2 border-t pt-3" aria-label="Dias desta semana">
          {diasDaSemana.map((dia) => (
            <button
              key={dia.data}
              type="button"
              onClick={() => selecionarDia(dia.data)}
              aria-pressed={dia.data === selectedDay}
              className={`rounded-lg border px-3 py-2 text-xs font-medium capitalize transition ${dia.data === selectedDay
                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                : "bg-background text-foreground hover:border-primary/50 hover:bg-muted"}`}
            >
              {formatarDia(dia.data)}
            </button>
          ))}
          <span className="self-center text-xs text-muted-foreground">Anterior/próxima data ou escolha outro dia no calendário.</span>
        </div>
      </section>

      <section aria-label="Resumo da operação do dia" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-xl border bg-card p-4 shadow-sm">
          <p className="text-xs text-muted-foreground">Pessoas previstas</p>
          <strong className="mt-1 block text-2xl">{pessoasPrevistas ?? "—"}</strong>
          <span className="text-xs text-muted-foreground">hóspedes da data selecionada</span>
        </article>
        <article className="rounded-xl border bg-card p-4 shadow-sm">
          <p className="text-xs text-muted-foreground">Serviços ativos</p>
          <strong className="mt-1 block text-2xl">{servicosAtivos.length}</strong>
          <span className="text-xs text-muted-foreground">inclui as refeições dos colaboradores</span>
        </article>
        <article className="rounded-xl border bg-card p-4 shadow-sm">
          <p className="text-xs text-muted-foreground">Cardápios definidos</p>
          <strong className="mt-1 block text-2xl">{servicosComCardapio} <span className="text-base font-normal text-muted-foreground">/ {servicosAtivos.length}</span></strong>
          <span className="text-xs text-muted-foreground">{servicosPendentes} serviço(s) precisam de definição</span>
        </article>
        <article className="rounded-xl border bg-card p-4 shadow-sm">
          <p className="text-xs text-muted-foreground">CMV do dia</p>
          <strong className="mt-1 block text-xl">A apurar</strong>
          <span className="text-xs text-muted-foreground">conforme fichas e custos cadastrados</span>
        </article>
      </section>

      {diaAtivo && !diaAtivo.ocupacao ? (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
          <p className="font-medium">Ocupação não lançada para este dia.</p>
          <p className="mt-1">Sem ocupação, as previsões de hóspedes e o briefing podem ficar incompletos. Lance os dados em <a className="underline" href="/hotelaria/restaurante/ocupacao">Ocupação</a>.</p>
        </div>
      ) : null}

      <section aria-label="Serviços do dia">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Serviços de {formatarDataBR(selectedDay)}</h2>
            <p className="text-sm text-muted-foreground">Abra um serviço para conferir pessoas, cardápio, briefing, produção e custo.</p>
          </div>
          <span className="text-xs text-muted-foreground">{servicosAtivos.length} serviço(s) ativo(s)</span>
        </div>
        {servicosAtivos.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Nenhum serviço ativo. Configure os serviços do restaurante.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {servicosAtivos.map((servico) => {
              const celula = diaAtivo?.servicos[servico.chave];
              const possuiCardapio = Boolean(celula?.menu);
              const imprimirServico = `/hotelaria/restaurante/briffing/imprimir?data=${encodeURIComponent(selectedDay)}&sel=${encodeURIComponent(`${selectedDay}:${servico.chave}`)}`;
              return (
                <article key={servico.chave} className="rounded-xl border bg-card p-4 shadow-sm transition hover:border-primary/40">
                  <button
                    type="button"
                    onClick={() => setAberto({
                      data: selectedDay,
                      servico: servico.chave as CardapioServico,
                      rotulo: servico.rotulo,
                      pessoas: celula?.pessoas ?? null,
                      equivalentes: celula?.equivalentes ?? null,
                    })}
                    className="w-full text-left"
                    aria-label={`Abrir ${servico.rotulo} de ${formatarDataBR(selectedDay)}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium uppercase tracking-wide text-primary">{servico.horario || HORARIOS_PADRAO[servico.chave] || "Horário a definir"}</p>
                        <h3 className="mt-1 text-base font-semibold">{servico.rotulo}</h3>
                      </div>
                      <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${possuiCardapio
                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"
                        : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"}`}>
                        {possuiCardapio ? "Cardápio definido" : "A planejar"}
                      </span>
                    </div>
                    <p className={`mt-4 min-h-10 text-sm ${possuiCardapio ? "text-foreground" : "text-muted-foreground"}`}>
                      {celula?.menu ?? "Sem cardápio definido para este serviço."}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
                      <span><b className="text-foreground">{celula?.pessoas ?? "—"}</b> pessoas previstas</span>
                      {celula?.equivalentes != null ? <span><b className="text-foreground">{celula.equivalentes}</b> adultos equivalentes</span> : null}
                    </div>
                  </button>
                  <div className="mt-3 flex items-center justify-between border-t pt-3">
                    <button
                      type="button"
                      onClick={() => setAberto({
                        data: selectedDay,
                        servico: servico.chave as CardapioServico,
                        rotulo: servico.rotulo,
                        pessoas: celula?.pessoas ?? null,
                        equivalentes: celula?.equivalentes ?? null,
                      })}
                      className="text-sm font-semibold text-primary hover:underline"
                    >
                      Abrir serviço e briefing
                    </button>
                    <a href={imprimirServico} target="_blank" rel="noreferrer" className="text-sm text-muted-foreground hover:text-primary hover:underline">
                      Imprimir briefing
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <details className="rounded-xl border bg-card">
        <summary className="cursor-pointer list-none p-4 font-semibold">
          <span>Selecionar várias datas para produção, briefings e compras</span>
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {selecionados.length ? `${selecionados.length} data(s) selecionada(s)` : "A seleção não altera a operação diária acima."}
          </span>
        </summary>
        <div className="space-y-4 border-t p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Datas de {formatarDia(inicio)} a {formatarDia(somarDias(inicio, 6))}</p>
              <p className="mt-1 text-xs text-muted-foreground">A seleção permanece ao navegar entre semanas, para montar períodos maiores.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => selecionarDia(somarDias(selectedDay, -7))}><ChevronLeft className="h-4 w-4" /> Semana anterior</Button>
              <Button variant="outline" size="sm" onClick={() => selecionarDia(hojeISO())}>Semana atual</Button>
              <Button variant="outline" size="sm" onClick={() => selecionarDia(somarDias(selectedDay, 7))}>Próxima semana <ChevronRight className="h-4 w-4" /></Button>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {diasDaSemana.map((dia) => (
              <label key={dia.data} className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 ${selecionados.includes(dia.data) ? "border-primary bg-primary/5" : "hover:bg-muted/40"}`}>
                <input type="checkbox" checked={selecionados.includes(dia.data)} onChange={() => alternarDia(dia.data)} />
                <span className="min-w-0">
                  <span className="block text-sm font-medium capitalize">{formatarDia(dia.data)}</span>
                  <span className="block text-xs text-muted-foreground">{dia.servicos?.almoco?.menu ?? "Sem cardápio de almoço"}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t pt-3">
            <Button variant="outline" size="sm" disabled={selecionados.length === 0} onClick={revisarSelecao}>
              Revisar produção e compras{selecionados.length ? ` (${selecionados.length})` : ""}
            </Button>
            <Button size="sm" disabled={selecionados.length === 0} onClick={() => void abrirOrcamento()}>
              Solicitar orçamento{selecionados.length ? ` (${selecionados.length})` : ""}
            </Button>
            {selecionados.length > 0 ? <Button variant="ghost" size="sm" onClick={() => setSelecionados([])}>Limpar seleção</Button> : null}
          </div>
        </div>
      </details>

      {aberto ? (
        <ServicoDialog
          key={`${aberto.data}:${aberto.servico}`}
          auth={auth}
          data={aberto.data}
          servico={aberto.servico}
          rotulo={aberto.rotulo}
          previsto={aberto.pessoas}
          equivalentesPrevistos={aberto.equivalentes}
          fechar={() => setAberto(null)}
          aoSalvar={() => void carregar()}
          telaCheia
        />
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
                  Necessidade do período: cardápio × ficha × previsão − estoque disponível.
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => setOrcamentoAberto(false)}>Fechar</Button>
            </div>

            {cotacaoCriada ? (
              <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm">
                <p className="font-medium">Orçamento solicitado.</p>
                <p className="mt-1 text-muted-foreground">
                  Agora receba as respostas em Cotações e escolha o fornecedor — a escolha gera a ordem de compra.
                </p>
              </div>
            ) : carregandoOrcamento ? (
              <p className="mt-4 text-sm text-muted-foreground">Calculando necessidades do período…</p>
            ) : necessidades.length === 0 ? (
              <p className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
                Nada a comprar no período: sem cardápio com ficha, ou o estoque cobre a necessidade.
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
                      Nenhum fornecedor ativo cadastrado.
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
                  <Button
                    size="sm"
                    disabled={criando || comprarSelecionados.length === 0 || fornecedoresSelecionados.length === 0}
                    onClick={() => void enviarCotacao()}
                  >
                    {criando ? "Solicitando…" : "Solicitar orçamento"}
                  </Button>
                  <p className="text-xs text-muted-foreground">A ordem de compra vem depois, ao escolher o orçamento vencedor.</p>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </AbPage>
  );
}
