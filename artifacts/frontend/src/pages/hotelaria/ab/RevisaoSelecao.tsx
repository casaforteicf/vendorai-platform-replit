import { diasValidos, periodo, somenteMarcados, urlRevisao } from "./datas-revisao";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import {
  calcularNecessidadesSelecao,
  criarCotacao,
  listarFornecedores,
  mensagemDoErro,
  type AbAuth,
  type Fornecedor,
  type NecessidadeSelecao,
} from "@/lib/ab/client";
import { abFetch, formatarDataBR, formatarNumero, mensagemApi } from "@/lib/ab/http";
import { useServicosRefeicao } from "@/lib/ab/servicos";
import { AbPage } from "@/components/ab/AbPage";
import { Button } from "@/components/ui/button";

/**
 * Revisão de datas e serviços (briefing §"Revisão de datas e compras").
 *
 * O calendário marca DATAS; aqui o operador escolhe quais refeições/eventos de
 * cada data entram na compra e na impressão. A seleção é enviada ao servidor
 * como pares (data, serviço) — não como intervalo — para permitir incluir a
 * ceia de 24/12 e o almoço de 25/12 deixando o café da manhã de fora.
 *
 * A necessidade é calculada no servidor com o mesmo motor do planejamento e da
 * geração de ordem (`/planejamento/necessidades-selecao`).
 */

type EventoCompra = { cardapioId: string; nome: string; hora: string; menu: string; base: number };
type Celula = { eventos?: EventoCompra[]; menu: string | null; pessoas: number | null; equivalentes: number | null };
type Dia = { data: string; servicos: Record<string, Celula> };
type RespostaCalendario = { inicio: string; dias: number; days: Dia[] };

type Opcao = { chave: string; rotulo: string; id: string; cardapioId: string; celula: Celula };
function opcoes(dia: Dia, servicos: Array<{ chave: string; rotulo: string }>): Opcao[] {
  return servicos.flatMap<Opcao>(({ chave, rotulo }) => {
    const celula = dia.servicos[chave];
    if (!celula) return [];
    const id = dia.data + "|" + chave;
    if (!celula.eventos?.length) return [{ chave, rotulo, id, cardapioId: "", celula }];
    return celula.eventos.map(e => ({
      chave, rotulo: [e.hora, e.nome, e.menu].join(" · "), id: id + "|" + e.cardapioId,
      cardapioId: e.cardapioId, celula: { menu: e.menu, equivalentes: e.base, pessoas: null },
    }));
  });
}

const CHAVE_SELECAO = "ab:selecao-compra";

type SelecaoInicial = { escolhidos?: Record<string, boolean>; datas: string[]; ocorrencias?: Array<{ data: string; servico: string; cardapioId?: string }>; insumosExcluidos?: string[] };

function lerSelecao(escopo: string): SelecaoInicial {
  try {
    const entrada = window.history.state?.abCompra;
    const salvo: SelecaoInicial | undefined = entrada?.escopo === escopo && entrada.url === window.location.href
      ? entrada.selecao : undefined;
    const query = new URLSearchParams(window.location.search).get("datas");
    if (query !== null) return salvo ?? { datas: diasValidos(query.split(",")) };
    const bruto = window.sessionStorage.getItem(CHAVE_SELECAO);
    if (!bruto) return salvo ?? { datas: [] };

    const dados = JSON.parse(bruto) as { escopo?: string; datas?: unknown; ocorrencias?: unknown; insumosExcluidos?: unknown };
    if (dados.escopo && dados.escopo !== escopo) return { datas: [] };
    if (!Array.isArray(dados.datas)) return { datas: [] };
    return {
      datas: diasValidos(dados.datas),
      ocorrencias: Array.isArray(dados.ocorrencias)
        ? dados.ocorrencias.filter((item): item is { data: string; servico: string } =>
            Boolean(item && typeof item === "object" && "data" in item && "servico" in item &&
              typeof (item as { data: unknown }).data === "string" &&
              typeof (item as { servico: unknown }).servico === "string"))
        : undefined,
      insumosExcluidos: Array.isArray(dados.insumosExcluidos)
        ? [...new Set(dados.insumosExcluidos.filter((item): item is string => typeof item === "string"))]
        : undefined,
    };
  } catch {
    return { datas: [] };
  }
}

export default function RevisaoSelecao() {
  const { user } = useAuth();
  return <RevisaoDoHotel key={JSON.stringify([user?.tenantId, user?.id])} />;
}

function RevisaoDoHotel() {
  const { user, token } = useAuth();
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId: user?.tenantId ?? "" }), [token, user?.tenantId]);
  const escopo = JSON.stringify([auth.tenantId, user?.id]);
  const [selecaoInicial] = useState(() => lerSelecao(escopo));
  const datas = selecaoInicial.datas;
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const novas = periodo(de, ate || de);
  const intervalo = periodo(datas[0] ?? "", datas.at(-1) ?? "");
  const excedido = datas.length > 0 && !intervalo.length;
  useEffect(() => {
    try { if (auth.tenantId) window.sessionStorage.removeItem(CHAVE_SELECAO); } catch { /* armazenamento indisponível */ }
  }, [auth.tenantId]);
  const [insumosExcluidos, setInsumosExcluidos] = useState<Set<string>>(() => new Set(selecaoInicial.insumosExcluidos ?? []));
  const ocorrenciasSolicitadas = useMemo(() => selecaoInicial.ocorrencias ?? [], [selecaoInicial.ocorrencias]);
  const { servicos: servicosConfigurados, carregado, erro: erroServicos } = useServicosRefeicao(auth);
  const servicosAtivos = useMemo(() => servicosConfigurados.filter((item) => item.ativo), [servicosConfigurados]);
  const [calendario, setCalendario] = useState<Dia[]>([]);
  const [escolhidos, setEscolhidos] = useState<Record<string, boolean>>(selecaoInicial.escolhidos ?? {});
  useEffect(() => {
    if (!auth.tenantId || !datas.length) return;
    try {
      const selecao = { ...selecaoInicial, escolhidos: calendario.length ? escolhidos : selecaoInicial.escolhidos, insumosExcluidos: [...insumosExcluidos] };
      window.history.replaceState({ ...window.history.state,
        abCompra: { escopo, url: window.location.href, selecao } }, "");
    } catch { /* A seleção continua na memória da tela. */ }
  }, [auth.tenantId, escopo, datas, selecaoInicial, escolhidos, insumosExcluidos, calendario.length]);
  const [necessidade, setNecessidade] = useState<NecessidadeSelecao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erroFornecedor, setErroFornecedor] = useState<string | null>(null);
  const [tentativa, repetir] = useState(0);
  const [tentativaFornecedor, repetirFornecedor] = useState(0);
  const [gerando, setGerando] = useState(false);
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([]);
  const [fornecedoresSelecionados, setFornecedoresSelecionados] = useState<string[]>([]);
  const [cotacaoCriada, setCotacaoCriada] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !datas.length || excedido) return;
    let ativo = true;
    setErroFornecedor(null);
    void listarFornecedores(auth).then((lista) => {
      if (!ativo) return;
      const disponiveis = lista.filter((item) => item.ativo);
      setFornecedores(disponiveis);
      const ids = new Set(disponiveis.map((item) => item.id));
      setFornecedoresSelecionados((atuais) => {
        const mantidos = atuais.filter((id) => ids.has(id));
        return mantidos.length ? mantidos : disponiveis.map((item) => item.id);
      });
    }).catch((falha) => {
      if (ativo) setErroFornecedor(mensagemDoErro(falha));
    });
    return () => { ativo = false; };
  }, [auth, datas.length, excedido, token, tentativaFornecedor]);

  const carregar = useCallback(async (cancelado: () => boolean) => {
    if (!token || !datas.length || excedido || !carregado) return;
    setCarregando(true);
    setErro(null);
    try {
      const inicio = datas[0]!;
      const fim = datas.at(-1)!;
      const dias =
        Math.round((new Date(`${fim}T12:00:00Z`).getTime() - new Date(`${inicio}T12:00:00Z`).getTime()) / 86_400_000) + 1;
      const dados = await abFetch<RespostaCalendario>(
        auth,
        `/calendario?inicio=${encodeURIComponent(inicio)}&dias=${Math.min(Math.max(dias, 1), 31)}`,
      );
      if (cancelado()) return;
      const marcados = somenteMarcados(dados.days ?? [], datas);
      if (datas.some(data => !marcados.some(d => d.data === data))) {
        throw new Error("O calendário retornou datas incompletas. Tente novamente.");
      }
      setCalendario(marcados);

      // Pré-seleciona o que tem cardápio; o operador desmarca o que não entra.
      setEscolhidos((atual) => {
        const proximo = { ...atual };
        for (const dia of marcados) {
          for (const servico of opcoes(dia, servicosAtivos)) {
            const chave = servico.id;
            const celula = servico.celula;
            if (proximo[chave] === undefined) {
              const solicitado = ocorrenciasSolicitadas.length === 0 || ocorrenciasSolicitadas.some((item) => item.data === dia.data && item.servico === servico.chave && (item.cardapioId === undefined || item.cardapioId === servico.cardapioId));
              proximo[chave] = !selecaoInicial.escolhidos && solicitado && Boolean(celula?.menu);
            }
          }
        }
        return proximo;
      });
    } catch (falha) {
      if (!cancelado()) setErro(mensagemApi(falha));
    } finally {
      if (!cancelado()) setCarregando(false);
    }
  }, [auth, carregado, datas, excedido, ocorrenciasSolicitadas, servicosAtivos, token, selecaoInicial.escolhidos]);

  useEffect(() => {
    if (calendario.length) return;
    let cancelado = false;
    void carregar(() => cancelado);
    return () => { cancelado = true; };
  }, [carregar, calendario.length, tentativa]);

  const ocorrencias = useMemo(() => {
    const lista: Array<{ data: string; servico: string; cardapioId?: string }> = [];
    for (const dia of calendario) {
      for (const servico of opcoes(dia, servicosAtivos)) {
        if (escolhidos[servico.id] && servico.celula.menu) {
          lista.push({ data: dia.data, servico: servico.chave, ...(servico.cardapioId ? { cardapioId: servico.cardapioId } : {}) });
        }
      }
    }
    return lista;
  }, [calendario, escolhidos, servicosAtivos]);

  useEffect(() => {
    let ativo = true;
    setNecessidade(null);
    if (!ocorrencias.length) { if (calendario.length) setCarregando(false); return; }
    setCarregando(true);
    setErro(null);
    void calcularNecessidadesSelecao(auth, ocorrencias)
      .then(resultado => { if (ativo) setNecessidade(resultado); })
      .catch(falha => { if (ativo) setErro(mensagemDoErro(falha)); })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, [auth, calendario, ocorrencias, tentativa]);

  /**
   * Impressão em lote: leva a seleção explícita para a tela de impressão.
   * Sem o parâmetro `sel`, a impressão mostraria todos os serviços do dia.
   */
  function imprimirSelecao() {
    if (ocorrencias.length === 0) {
      setErro("Selecione pelo menos uma refeição ou evento.");
      return;
    }
    const datas = [...new Set(ocorrencias.map((item) => item.data))].sort();
    const sel = ocorrencias.map((item) => `${item.data}:${item.cardapioId ?? item.servico}`).join(",");
    window.open(
      `/hotelaria/restaurante/briffing/imprimir?dias=${datas.join(",")}&sel=${encodeURIComponent(sel)}`,
      "_blank",
    );
  }

  async function criarSolicitacaoCotacao() {
    setErro(null);
    setAviso(null);
    setCotacaoCriada(null);
    if (ocorrencias.length === 0) {
      setErro("Selecione pelo menos uma refeição ou evento.");
      return;
    }
    if (aComprar.length === 0) {
      setErro("Não há falta de insumos para cotar nesta seleção.");
      return;
    }
    const itensCotacao = aComprar.filter((item) => /^[0-9a-f-]{36}$/i.test(item.insumoId));
    if (itensCotacao.length !== aComprar.length) {
      setErro("Há itens sem vínculo com o cadastro de insumos. Corrija o mapeamento antes de cotar.");
      return;
    }
    const fornecedorIds = fornecedoresSelecionados.filter((id) => fornecedores.some((item) => item.id === id && item.ativo));
    if (fornecedorIds.length === 0) {
      setErro("Selecione ao menos um fornecedor ativo para criar a cotação.");
      return;
    }
    setGerando(true);
    try {
      const rotulos = new Map(calendario.flatMap(d => opcoes(d, servicosAtivos)).map(o => [o.id, o.rotulo] as const));
      const datasDaSelecao = [...new Set(ocorrencias.map((item) => item.data))].sort();
      const cotacao = await criarCotacao(auth, {
        dataInicio: datasDaSelecao[0]!,
        dataFim: datasDaSelecao.at(-1)!,
        observacao: `A&B · ${ocorrencias.length} serviço(s) selecionado(s): ${ocorrencias.map((item) => `${formatarDataBR(item.data)} ${rotulos.get([item.data, item.servico, item.cardapioId].filter(Boolean).join("|")) ?? item.servico}`).join("; ")}`.slice(0, 1000),
        itens: itensCotacao.map((item) => ({ insumoId: item.insumoId, quantidade: Math.round(item.comprar * 1000) / 1000 })),
        fornecedorIds,
      });
      setCotacaoCriada(cotacao.id);
      setAviso("Cotação criada. Compare as respostas e adjudique os itens em Cotações; a ordem só será criada após escolher o fornecedor.");
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setGerando(false);
    }
  }

  const aComprar = (necessidade?.necessidades ?? []).filter((item) => item.comprar > 0 && !insumosExcluidos.has(item.insumoId));
  const itensSemVinculo = aComprar.filter((item) => !/^[0-9a-f-]{36}$/i.test(item.insumoId)).length;
  const semDados = datas.length === 0;

  return (
    <AbPage
      titulo="Revisar compras do período"
      descricao="Confira os serviços, calcule as faltas e crie uma cotação. A ordem de compra nasce depois da adjudicação do fornecedor."
      erro={erro}
      aviso={aviso}
      carregando={carregando && calendario.length === 0}
      acoes={
        <Link href={"/hotelaria/restaurante/calendario" + (datas.length ? "?data=" + datas[0] : "")} className="rounded-md border px-3 py-2 text-sm hover:bg-muted">
          ← Voltar ao calendário
        </Link>
      }
    >
      {erroServicos && <p role="alert">{erroServicos}</p>}
      {erroFornecedor && <div role="alert" className="space-y-2 text-sm">
        <p>Fornecedores · {erroFornecedor}</p>
        <Button variant="outline" onClick={() => repetirFornecedor(n => n + 1)}>Recarregar fornecedores</Button>
      </div>}
      {erro && !necessidade && !carregando && (
        <Button variant="outline" onClick={() => { setCalendario([]); repetir(n => n + 1); }}>Tentar novamente</Button>
      )}
      <details open={semDados || excedido} className="mb-4 rounded-lg border p-4 text-sm">
        <summary className="cursor-pointer font-semibold">
          {semDados ? "Escolha um dia ou período" : "Alterar datas da revisão"}
        </summary>
        {excedido && <p role="alert">Escolha um período de até 31 dias.</p>}
        {!semDados && <p className="mt-2">Ao trocar o período, você escolhe os serviços e insumos novamente.</p>}
        <div className="mt-3 grid gap-3 sm:grid-cols-3 sm:items-end">
          <label className="min-w-0">Dia inicial
            <input className="block h-11 w-full min-w-0 rounded border bg-background px-2" type="date" value={de} onChange={e => setDe(e.target.value)} />
          </label>
          <label className="min-w-0">Dia final (opcional)
            <input className="block h-11 w-full min-w-0 rounded border bg-background px-2" type="date" min={de} value={ate} onChange={e => setAte(e.target.value)} />
          </label>
          <Button disabled={!novas.length || gerando} onClick={() => window.location.assign(urlRevisao(novas))}>Revisar serviços</Button>
        </div>
        {de && !novas.length && <p role="alert">Confira a ordem das datas e o limite de 31 dias.</p>}
      </details>
      {semDados || excedido ? null : (
        <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
          <section className="space-y-3 rounded-lg border p-4">
            <h2 className="font-semibold">Datas e serviços selecionados</h2>
            <p className="text-xs text-muted-foreground">
              Desmarque o que não entra na compra nem na impressão.
            </p>
            {calendario
              .filter((dia) => datas.includes(dia.data))
              .map((dia) => (
                <div key={dia.data} className="rounded-md border p-3">
                  <p className="text-sm font-medium">{formatarDataBR(dia.data)}</p>
                  <div className="mt-2 space-y-1">
                    {opcoes(dia, servicosAtivos).map((servico) => {
                      const celula = servico.celula;
                      if (!celula) return null;
                      const chave = servico.id;
                      return (
                        <label key={chave} className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            disabled={gerando || !celula.menu}
                            checked={Boolean(celula.menu && escolhidos[chave])}
                            onChange={(event) =>
                              setEscolhidos((atual) => ({ ...atual, [chave]: event.target.checked }))
                            }
                            aria-label={`${servico.rotulo} de ${formatarDataBR(dia.data)}`}
                          />
                          <span className="flex-1">{servico.rotulo}</span>
                          <span className="text-xs text-muted-foreground">
                            {servico.cardapioId ? formatarNumero(celula.equivalentes ?? 0) + " equiv." : celula.menu ? `${formatarNumero(celula.pessoas ?? 0)} pax` : "sem cardápio"}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
          </section>

          <section className="space-y-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">Compras da seleção</h2>
              <span className="text-xs text-muted-foreground">
                {ocorrencias.length} ocorrência(s) · {necessidade?.dias.length ?? 0} com cardápio
              </span>
            </div>

            {(necessidade?.avisos.length ?? 0) > 0 && (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
                <p className="font-medium">Cálculo com pendências</p>
                <ul className="mt-1 list-disc pl-5">
                  {(necessidade?.avisos ?? []).map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2">Insumo</th>
                    <th className="p-2 text-right">Necessário</th>
                    <th className="p-2 text-right">Estoque</th>
                    <th className="p-2 text-right">A comprar</th>
                  </tr>
                </thead>
                <tbody>
                  {(necessidade?.necessidades ?? []).map((item) => (
                    <tr key={`${item.insumoId}-${item.unidade}`} className="border-t">
                      <td className="p-2">
                        {item.comprar > 0 ? (
                          <label className="flex items-start gap-2">
                            <input
                              type="checkbox"
                              checked={!insumosExcluidos.has(item.insumoId)}
                              onChange={(event) => setInsumosExcluidos((atuais) => {
                                const proximo = new Set(atuais);
                                if (event.target.checked) proximo.delete(item.insumoId);
                                else proximo.add(item.insumoId);
                                return proximo;
                              })}
                              aria-label={`${insumosExcluidos.has(item.insumoId) ? "Incluir" : "Excluir"} ${item.insumoNome} da cotação`}
                            />
                        {item.insumoNome}{" "}
                        <span className="text-xs text-muted-foreground">({item.unidade})</span>
                          </label>
                        ) : <span>{item.insumoNome} <span className="text-xs text-muted-foreground">({item.unidade})</span></span>}
                      </td>
                      <td className="p-2 text-right tabular-nums">{formatarNumero(item.necessario)}</td>
                      <td className="p-2 text-right tabular-nums">{formatarNumero(item.disponivel)}</td>
                      <td className="p-2 text-right font-medium tabular-nums">
                        {item.comprar > 0 ? formatarNumero(item.comprar) : "—"}
                      </td>
                    </tr>
                  ))}
                  {(necessidade?.necessidades.length ?? 0) === 0 && (
                    <tr>
                      <td colSpan={4} className="p-4 text-center text-muted-foreground">
                        {carregando || !carregado ? "Consultando dados…"
                          : erro && !necessidade ? "Cálculo indisponível."
                          : ocorrencias.length === 0
                          ? "Selecione ao menos uma refeição."
                          : "Nenhum insumo calculado — confira fichas e porções."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
              <p className="text-xs text-muted-foreground">
                {!necessidade ? "Aguardando cálculo das necessidades."
                  : aComprar.length > 0
                  ? `${aComprar.length} insumo(s) incluído(s) na cotação. ${itensSemVinculo ? `${itensSemVinculo} sem vínculo no catálogo. ` : ""}A ordem será criada após comparar as cotações.`
                  : necessidade?.necessidades.some((item) => item.comprar > 0)
                    ? "Todos os itens com falta foram excluídos da cotação."
                    : "Sem falta de insumo para a seleção."}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={ocorrencias.length === 0}
                  onClick={imprimirSelecao}
                >
                  Imprimir selecionadas
                </Button>
                {cotacaoCriada ? (
                  <Link href="/hotelaria/restaurante/cotacoes" className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90">
                    Abrir cotações
                  </Link>
                ) : (
                  <Button
                    type="button"
                    disabled={carregando || gerando || ocorrencias.length === 0 || aComprar.length === 0 || itensSemVinculo > 0 || fornecedoresSelecionados.length === 0}
                    onClick={() => void criarSolicitacaoCotacao()}
                  >
                    {gerando ? "Criando cotação…" : "Criar cotação"}
                  </Button>
                )}
              </div>
            </div>
            {aComprar.length > 0 ? (
              <div className="border-t pt-3">
                <h3 className="text-sm font-medium">Fornecedores da cotação</h3>
                {erroFornecedor ? null : fornecedores.length === 0 ? (
                  <p className="mt-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
                    Nenhum fornecedor ativo disponível. Cadastre ou ative um fornecedor antes de criar a cotação.
                  </p>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {fornecedores.map((fornecedor) => (
                      <label key={fornecedor.id} className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                        <input
                          type="checkbox"
                          checked={fornecedoresSelecionados.includes(fornecedor.id)}
                          onChange={(event) => setFornecedoresSelecionados((atuais) => event.target.checked
                            ? [...new Set([...atuais, fornecedor.id])]
                            : atuais.filter((id) => id !== fornecedor.id))}
                        />
                        {fornecedor.nome}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </section>
        </div>
      )}
    </AbPage>
  );
}
