import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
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
import { AbPage } from "@/components/ab/AbPage";
import { Button } from "@/components/ui/button";
import ServicoDialog from "@/pages/hotelaria/ab/ServicoDialog";

type Celula = { menu: string | null; pessoas: number | null; equivalentes: number | null };
type Dia = { data: string; servicos: Record<string, Celula>; ocupacao?: { adultos: number | null; criancas: number | null } | null };
type Resposta = { inicio: string; dias: number; days: Dia[] };

const SERVICOS: Array<{ chave: CardapioServico; rotulo: string; hora: string }> = [
  { chave: "cafe_manha", rotulo: "Café da manhã", hora: "07:00" },
  { chave: "lanche_manha", rotulo: "Lanche temático", hora: "11:00" },
  { chave: "almoco", rotulo: "Almoço", hora: "11:30" },
  { chave: "lanche_tarde", rotulo: "Temática", hora: "17:00" },
  { chave: "jantar", rotulo: "Jantar", hora: "19:30" },
];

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
  const [inicio, setInicio] = useState(() => segundaISO(new Date()));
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

  return (
    <AbPage
      titulo="Calendário da operação"
      descricao="Café, lanche, almoço, temática e jantar. Abra a refeição para editar pessoas, cardápio, briefing e custo."
      erro={erro}
      aviso={aviso}
      carregando={carregando && !dados}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Semana de {formatarDia(inicio)} a {formatarDia(somarDias(inicio, 6))}.</p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setInicio(somarDias(inicio, -7))}><ChevronLeft className="h-4 w-4" />Anterior</Button>
          <Button variant="outline" size="sm" onClick={() => setInicio(segundaISO(new Date()))}>Hoje</Button>
          <Button variant="outline" size="sm" onClick={() => setInicio(somarDias(inicio, 7))}>Próxima<ChevronRight className="h-4 w-4" /></Button>
          <Button variant="outline" size="sm" disabled={selecionados.length === 0} onClick={revisarSelecao}>
            Revisar seleção{selecionados.length > 0 ? ` (${selecionados.length})` : ""}
          </Button>
          <Button size="sm" disabled={selecionados.length === 0} onClick={() => void abrirOrcamento()}>
            Solicitar orçamento{selecionados.length > 0 ? ` (${selecionados.length})` : ""}
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Marque os dias na coluna da semana. <strong>Revisar seleção</strong> escolhe as refeições de cada dia e
        calcula a compra; <strong>Solicitar orçamento</strong> pede preço aos fornecedores. A ordem só nasce
        depois da análise das respostas em Cotações.
      </p>

      {(() => {
        const semOcupacao = (dados?.days ?? []).filter((dia) => !dia.ocupacao);
        if (semOcupacao.length === 0) return null;
        return (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
            <p className="font-medium">
              {semOcupacao.length} de {dados?.days.length ?? 0} dia(s) da semana sem ocupação lançada.
            </p>
            <p className="mt-1">
              Sem ocupação não existe previsão, briefing nem necessidade de compra. Lance em{" "}
              <a className="underline" href="/hotelaria/restaurante/ocupacao">Ocupação</a> — o número de quem
              <strong> dorme aquela noite</strong> — e volte aqui.
            </p>
          </div>
        );
      })()}

      <div className="hidden overflow-x-auto rounded-xl border bg-card md:block">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b bg-muted/40">
              <th className="p-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">Refeição</th>
              {(dados?.days ?? []).map((dia) => (
                <th key={dia.data} className="p-2 text-center text-xs font-medium capitalize">
                  <label className="flex flex-col items-center gap-1">
                    <input
                      type="checkbox"
                      checked={selecionados.includes(dia.data)}
                      onChange={() => alternarDia(dia.data)}
                      aria-label={`Selecionar ${formatarDataBR(dia.data)} para orçamento`}
                    />
                    <span>{formatarDia(dia.data)}</span>
                  </label>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SERVICOS.map((servico) => (
              <tr key={servico.chave} className="border-t">
                <th className="p-2 text-left">
                  <span className="block font-medium">{servico.rotulo}</span>
                  <span className="text-xs text-muted-foreground">{servico.hora}</span>
                </th>
                {(dados?.days ?? []).map((dia) => {
                  const celula = dia.servicos[servico.chave];
                  return (
                    <td key={`${dia.data}-${servico.chave}`} className="p-1 align-top">
                      <button
                        type="button"
                        onClick={() => setAberto({ data: dia.data, servico: servico.chave, rotulo: servico.rotulo, pessoas: celula?.pessoas ?? null, equivalentes: celula?.equivalentes ?? null })}
                        className="h-full w-full rounded-lg border border-transparent p-2 text-left transition hover:border-primary hover:bg-muted/40"
                      >
                        <span className={`block truncate text-xs font-medium ${celula?.menu ? "text-foreground" : "text-muted-foreground"}`}>
                          {celula?.menu ?? "Sem cardápio"}
                        </span>
                        <span className={`mt-1 block text-xs ${celula?.pessoas == null ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground"}`}>
                          {celula?.pessoas != null
                            ? `${celula.pessoas} pessoas`
                            : dia.ocupacao
                              ? "sem previsão · confirme a demanda"
                              : "sem ocupação"}
                        </span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile: a tabela de 7 colunas vira lista de dias; o dia abre no painel. */}
      <div className="space-y-3 md:hidden">
        {(dados?.days ?? []).map((dia) => (
          <div key={dia.data} className="rounded-xl border bg-card p-3">
            <label className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium capitalize">{formatarDia(dia.data)}</span>
              <input
                type="checkbox"
                checked={selecionados.includes(dia.data)}
                onChange={() => alternarDia(dia.data)}
                aria-label={`Selecionar ${formatarDataBR(dia.data)} para orçamento`}
              />
            </label>
            <div className="mt-2 divide-y">
              {SERVICOS.map((servico) => {
                const celula = dia.servicos[servico.chave];
                return (
                  <button
                    key={`${dia.data}-${servico.chave}-m`}
                    type="button"
                    onClick={() =>
                      setAberto({
                        data: dia.data,
                        servico: servico.chave,
                        rotulo: servico.rotulo,
                        pessoas: celula?.pessoas ?? null,
                        equivalentes: celula?.equivalentes ?? null,
                      })
                    }
                    className="flex w-full items-center justify-between gap-2 py-2 text-left"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{servico.rotulo}</span>
                      <span className="text-xs text-muted-foreground">{servico.hora}</span>
                    </span>
                    <span className="shrink-0 text-right text-xs">
                      <span className={`block truncate ${celula?.menu ? "text-foreground" : "text-muted-foreground"}`}>
                        {celula?.menu ?? "Sem cardápio"}
                      </span>
                      <span className={celula?.pessoas == null ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground"}>
                        {celula?.pessoas != null
                          ? `${celula.pessoas} pessoas`
                          : dia.ocupacao
                            ? "sem previsão"
                            : "sem ocupação"}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        {(dados?.days.length ?? 0) === 0 && (
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
            Nenhum dia nesta semana.
          </p>
        )}
      </div>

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
