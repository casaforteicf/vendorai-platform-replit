import { lerPrecos } from "./cotacao-csv";
import { abFetch, hojeISO } from "@/lib/ab/http";
import { confirmar } from "@/components/ab/Confirmar";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import RestaurantModulesNav from "@/pages/hotelaria/RestaurantModulesNav";
import { useAuth } from "@/contexts/AuthContext";
import {
  criarCotacao, listarFornecedores, listarNecessidadesPlanejamento, type Fornecedor, type NecessidadePlanejamento,
  adjudicarItens,
  listarCotacoes,
  obterComparativo,
  obterCotacao,
  mensagemDoErro,
  responderCotacaoPorItem,
  selecionarCotacao,
  type AbAuth,
  type ComparativoCotacao,
  type Cotacao,
} from "@/lib/ab/client";

/**
 * Cotações de compra do A&B.
 *
 * Antes esta tela só listava e escolhia um fornecedor (com `window.prompt`).
 * A API já tinha resposta por item, comparativo e adjudicação por item — nada
 * disso chegava ao operador (achado do AB-40). Agora:
 *
 *  1. a proposta é registrada por item, com preço unitário;
 *  2. o comparativo mostra o preço de cada fornecedor por item e marca o menor;
 *  3. a adjudicação escolhe fornecedor **por item** e gera uma ordem por
 *     fornecedor — sempre em `sugerida`, nunca aprovada automaticamente.
 */

const MOEDA = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const NUMERO = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });

function numero(texto: string): number | null {
  const limpo = texto.trim().replace(",", ".");
  if (!limpo) return null;
  const valor = Number(limpo);
  return Number.isFinite(valor) ? valor : null;
}

type RespostaAberta = {
  fornecedorId: string;
  precos: Record<string, string>;
  prazo: string;
  condicoes: string;
} | null;

export default function AbCotacoes() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);

  const [cotacoes, setCotacoes] = useState<Cotacao[]>([]);
  const [selecionada, setSelecionada] = useState<Cotacao | null>(null);
  const [comparativo, setComparativo] = useState<ComparativoCotacao | null>(null);
  const [resposta, setResposta] = useState<RespostaAberta>(null);
  const [escolhas, setEscolhas] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    if (!tenantId || !token) return;
    try {
      setCotacoes(await listarCotacoes(auth));
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    }
  }, [auth, tenantId, token]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function abrir(cotacao: Cotacao) {
    setErro(null);
    setAviso(null);
    setResposta(null);
    setEscolhas({});
    try {
      const [detalhe, comp] = await Promise.all([
        obterCotacao(auth, cotacao.id),
        obterComparativo(auth, cotacao.id),
      ]);
      setSelecionada(detalhe);
      setComparativo(comp);
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    }
  }

  async function recarregarSelecionada() {
    if (!selecionada) return;
    const [detalhe, comp] = await Promise.all([
      obterCotacao(auth, selecionada.id),
      obterComparativo(auth, selecionada.id),
    ]);
    setSelecionada(detalhe);
    setComparativo(comp);
  }

  function abrirResposta(fornecedorId: string) {
    const itens = comparativo?.itens ?? [];
    const precos: Record<string, string> = {};
    for (const item of itens) {
      const oferta = item.ofertas.find((o) => o.fornecedorId === fornecedorId);
      precos[item.itemId] = oferta ? String(oferta.precoUnitario) : "";
    }
    setResposta({ fornecedorId, precos, prazo: "", condicoes: "" });
  }

  const totalResposta = useMemo(() => {
    if (!resposta || !comparativo) return 0;
    let total = 0;
    for (const item of comparativo.itens) {
      const preco = numero(resposta.precos[item.itemId] ?? "");
      if (preco !== null && preco > 0) total += preco * item.quantidade;
    }
    return total;
  }, [comparativo, resposta]);

  async function salvarResposta() {
    if (!selecionada || !resposta || !comparativo) return;
    setErro(null);
    setAviso(null);

    const itens = comparativo.itens.flatMap((item) => {
      const preco = numero(resposta.precos[item.itemId] ?? "");
      if (preco === null || preco <= 0) return [];
      return [{ itemId: item.itemId, precoUnitario: preco }];
    });
    if (itens.length === 0) {
      setErro("Informe o preço de pelo menos um item da proposta.");
      return;
    }

    setOcupado(true);
    try {
      await responderCotacaoPorItem(auth, selecionada.id, {
        fornecedorId: resposta.fornecedorId,
        itens,
        prazoEntregaDias: numero(resposta.prazo) ?? undefined,
        condicoesPagamento: resposta.condicoes.trim() || null,
      });
      setResposta(null);
      await recarregarSelecionada();
      await carregar();
      setAviso(`Proposta registrada com ${itens.length} item(ns).`);
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  function melhorFornecedor(itemId: string): string {
    const item = comparativo?.itens.find((linha) => linha.itemId === itemId);
    return item?.melhor?.fornecedorId ?? "";
  }

  async function adjudicar() {
    if (!selecionada || !comparativo) return;
    setErro(null);
    setAviso(null);

    const itens = comparativo.itens.flatMap((item) => {
      const fornecedorId = escolhas[item.itemId] || melhorFornecedor(item.itemId);
      return fornecedorId ? [{ itemId: item.itemId, fornecedorId }] : [];
    });
    if (itens.length === 0) {
      setErro("Nenhum item tem proposta registrada para adjudicar.");
      return;
    }

    setOcupado(true);
    try {
      const resultado = await adjudicarItens(auth, selecionada.id, itens);
      await recarregarSelecionada();
      await carregar();
      setAviso(
        `${resultado.ordens.length} ordem(ns) sugerida(s) criada(s) por item. Revise e aprove em Compras.`,
      );
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  async function escolherTudo(fornecedorId: string, nome: string | null) {
    if (!selecionada) return;
    if (!(await confirmar(`Escolher ${nome ?? fornecedorId} para TODOS os itens e gerar a ordem?`))) return;
    setErro(null);
    setOcupado(true);
    try {
      const resultado = await selecionarCotacao(auth, selecionada.id, fornecedorId);
      await recarregarSelecionada();
      await carregar();
      setAviso(`Ordem criada para ${resultado.fornecedor ?? "fornecedor"}. Aprove em Compras.`);
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  const fornecedores = comparativo?.fornecedores ?? [];
  const itensComparativo = comparativo?.itens ?? [];

  return (
    <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-8">
      <RestaurantModulesNav />
      <header>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Hotelaria · A&amp;B
        </p>
        <h1 className="mt-1 text-2xl font-semibold">Cotações de compra</h1>
        <p className="text-sm text-muted-foreground">
          Registre o preço por item de cada fornecedor, compare e adjudique item a item.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Link href="/hotelaria/restaurante/calendario" className="rounded-md border px-3 py-1.5 text-sm hover:bg-muted">
            Calendário
          </Link>
          <Link href="/hotelaria/restaurante/compras" className="rounded-md border px-3 py-1.5 text-sm hover:bg-muted">
            Compras
          </Link>
        </div>
      </header>
      <NovaCotacao key={tenantId} auth={auth} abrir={async c=>{await carregar();await abrir(c);}}/>

      {erro && (
        <div role="alert" className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-800 dark:text-red-300">
          {erro}
        </div>
      )}
      {aviso && (
        <div role="status" className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-800 dark:text-emerald-300">
          {aviso}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
        <section className="space-y-2 rounded-lg border p-4">
          <h2 className="font-semibold">Cotações</h2>
          {cotacoes.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Nenhuma cotação. Peça orçamento pelo calendário ou pelo planejamento.
            </p>
          )}
          {cotacoes.map((cotacao) => (
            <button
              key={cotacao.id}
              type="button"
              onClick={() => void abrir(cotacao)}
              className={`w-full rounded-md border p-3 text-left text-sm ${selecionada?.id === cotacao.id ? "ring-2 ring-primary" : ""}`}
            >
              <p className="font-medium">
                {cotacao.dataInicio} → {cotacao.dataFim}
              </p>
              <p className="text-xs text-muted-foreground">{cotacao.status}</p>
            </button>
          ))}
        </section>

        <section className="space-y-4 rounded-lg border p-4">
          {!selecionada && <p className="text-sm text-muted-foreground">Selecione uma cotação.</p>}

          {selecionada && (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="font-semibold">
                    Cotação {selecionada.dataInicio} → {selecionada.dataFim}
                  </h2>
                  <p className="text-sm text-muted-foreground">Status: {selecionada.status}</p>
                </div>
                <button
                  type="button"
                  className="rounded-md border px-3 py-1.5 text-sm"
                  onClick={() => void recarregarSelecionada()}
                >
                  Atualizar
                </button>
              </div>

              <div>
                <h3 className="font-medium">Fornecedores convidados</h3>
                {["aberta","respondida"].includes(selecionada.status) && <button type="button" disabled={ocupado} className="rounded border px-3 py-2" onClick={async()=>{
                  if(!await confirmar("Enviar por e-mail a lista de itens e quantidades a todos os convidados pendentes desta cotação?"))return;
                  setOcupado(true);
                  try{
                    const r=await abFetch<{aceitos:number;falhas:string[]}>(auth,`/cotacoes/${selecionada.id}/convidar`,{method:"POST",body:"{}"});
                    await recarregarSelecionada();
                    setAviso("E-mails aceitos para envio: "+r.aceitos+(r.falhas.length?". Falhas: "+r.falhas.join(", "):""));
                  } catch(e){setErro(mensagemDoErro(e));} finally{setOcupado(false);}
                }}>Enviar cotação aos convidados pendentes</button>}
                <div className="mt-2 space-y-2">
                  {fornecedores.length === 0 && (
                    <p className="text-sm text-muted-foreground">Nenhum fornecedor convidado.</p>
                  )}
                  {fornecedores.map((fornecedor) => {
                    const emEdicao = resposta?.fornecedorId === fornecedor.fornecedorId;
                    return (
                      <div key={fornecedor.id} className="rounded-md border p-3 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-medium">{fornecedor.nome ?? fornecedor.fornecedorId}</p>
                            <p className="text-xs text-muted-foreground">
                              {fornecedor.status}
                              {fornecedor.valorTotal ? ` · ${MOEDA.format(Number(fornecedor.valorTotal))}` : ""}
                              {fornecedor.prazoEntregaDias !== null ? ` · ${fornecedor.prazoEntregaDias} dia(s)` : ""}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              className="rounded-md border px-2 py-1 text-xs"
                              disabled={ocupado}
                              onClick={() => abrirResposta(fornecedor.fornecedorId)}
                            >
                              {emEdicao ? "Editando…" : "Registrar preços"}
                            </button>
                            {fornecedor.status === "respondido" && (
                              <button
                                type="button"
                                className="rounded-md border px-2 py-1 text-xs"
                                disabled={ocupado}
                                onClick={() => void escolherTudo(fornecedor.fornecedorId, fornecedor.nome)}
                              >
                                Escolher para tudo
                              </button>
                            )}
                          </div>
                        </div>

                        {emEdicao && resposta && (
                          <div className="mt-3 space-y-3 border-t pt-3">
                            <label className="block">Importar preços em CSV · item;preco · ex. Arroz;4,50
                              <input type="file" accept=".csv,text/csv" className="block" disabled={ocupado} onChange={async e=>{
                                const file=e.target.files?.[0];e.target.value="";
                                if(!file||!comparativo)return;
                                try{
                                  if(file.size>500000)throw Error("Arquivo maior que 500 KB.");
                                  const precos=lerPrecos(await file.text(),comparativo.itens);
                                  setResposta(r=>r?.fornecedorId===fornecedor.fornecedorId?{...r,precos:{...r.precos,...precos}}:r);
                                  setAviso("Confira os preços importados antes de salvar.");
                                }catch(e){setErro(mensagemDoErro(e));}
                              }}/>
                            </label>
                            <table className="w-full text-sm">
                              <thead className="text-left text-xs text-muted-foreground">
                                <tr>
                                  <th className="py-1">Item</th>
                                  <th className="py-1 text-right">Qtd.</th>
                                  <th className="py-1 text-right">Preço unitário</th>
                                  <th className="py-1 text-right">Subtotal</th>
                                </tr>
                              </thead>
                              <tbody>
                                {itensComparativo.map((item) => {
                                  const preco = numero(resposta.precos[item.itemId] ?? "");
                                  return (
                                    <tr key={item.itemId} className="border-t">
                                      <td className="py-1">{item.insumoNome}</td>
                                      <td className="py-1 text-right tabular-nums">
                                        {NUMERO.format(item.quantidade)} {item.unidade}
                                      </td>
                                      <td className="py-1 text-right">
                                        <input
                                          inputMode="decimal"
                                          className="w-24 rounded-md border p-1 text-right"
                                          value={resposta.precos[item.itemId] ?? ""}
                                          onChange={(event) =>
                                            setResposta({
                                              ...resposta,
                                              precos: { ...resposta.precos, [item.itemId]: event.target.value },
                                            })
                                          }
                                          aria-label={`Preço de ${item.insumoNome}`}
                                        />
                                      </td>
                                      <td className="py-1 text-right tabular-nums">
                                        {preco === null ? "—" : MOEDA.format(preco * item.quantidade)}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                              <tfoot>
                                <tr className="border-t font-medium">
                                  <td className="py-1" colSpan={3}>
                                    Total da proposta
                                  </td>
                                  <td className="py-1 text-right tabular-nums">{MOEDA.format(totalResposta)}</td>
                                </tr>
                              </tfoot>
                            </table>

                            <div className="flex flex-wrap items-end gap-2">
                              <label className="text-xs">
                                Prazo (dias)
                                <input
                                  inputMode="numeric"
                                  className="mt-1 block w-24 rounded-md border p-1.5"
                                  value={resposta.prazo}
                                  onChange={(event) => setResposta({ ...resposta, prazo: event.target.value })}
                                />
                              </label>
                              <label className="text-xs">
                                Condições de pagamento
                                <input
                                  className="mt-1 block w-56 rounded-md border p-1.5"
                                  value={resposta.condicoes}
                                  onChange={(event) => setResposta({ ...resposta, condicoes: event.target.value })}
                                  placeholder="Ex.: 28 dias"
                                />
                              </label>
                              <button
                                type="button"
                                className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-60"
                                disabled={ocupado}
                                onClick={() => void salvarResposta()}
                              >
                                {ocupado ? "Salvando…" : "Salvar proposta"}
                              </button>
                              <button
                                type="button"
                                className="rounded-md border px-3 py-2 text-sm"
                                onClick={() => setResposta(null)}
                              >
                                Cancelar
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <h3 className="font-medium">Comparativo por item</h3>
                <p className="text-xs text-muted-foreground">
                  Menor preço por item destacado. Escolha o fornecedor de cada linha e adjudique.
                </p>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="p-1">Item</th>
                        <th className="p-1 text-right">Qtd.</th>
                        {fornecedores.map((fornecedor) => (
                          <th key={fornecedor.fornecedorId} className="p-1 text-right">
                            {fornecedor.nome ?? "Fornecedor"}
                          </th>
                        ))}
                        <th className="p-1">Adjudicar para</th>
                      </tr>
                    </thead>
                    <tbody>
                      {itensComparativo.map((item) => (
                        <tr key={item.itemId} className="border-t">
                          <td className="p-1">{item.insumoNome}</td>
                          <td className="p-1 text-right tabular-nums">
                            {NUMERO.format(item.quantidade)} {item.unidade}
                          </td>
                          {fornecedores.map((fornecedor) => {
                            const oferta = item.ofertas.find((o) => o.fornecedorId === fornecedor.fornecedorId);
                            const melhor = item.melhor?.fornecedorId === fornecedor.fornecedorId;
                            return (
                              <td
                                key={fornecedor.fornecedorId}
                                className={`p-1 text-right tabular-nums ${melhor ? "font-semibold text-emerald-700 dark:text-emerald-300" : ""}`}
                              >
                                {oferta ? MOEDA.format(oferta.precoUnitario) : "—"}
                              </td>
                            );
                          })}
                          <td className="p-1">
                            <select
                              className="w-full rounded-md border p-1 text-xs"
                              value={escolhas[item.itemId] ?? melhorFornecedor(item.itemId)}
                              onChange={(event) =>
                                setEscolhas((atual) => ({ ...atual, [item.itemId]: event.target.value }))
                              }
                              aria-label={`Fornecedor escolhido para ${item.insumoNome}`}
                            >
                              <option value="">— sem escolha —</option>
                              {item.ofertas.map((oferta) => (
                                <option key={oferta.fornecedorId} value={oferta.fornecedorId}>
                                  {oferta.fornecedorNome ?? oferta.fornecedorId}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                      {itensComparativo.length === 0 && (
                        <tr>
                          <td colSpan={4 + fornecedores.length} className="p-3 text-center text-muted-foreground">
                            Nenhum item nesta cotação.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="mt-3">
                  <button
                    type="button"
                    className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-60"
                    disabled={ocupado || itensComparativo.length === 0}
                    onClick={() => void adjudicar()}
                  >
                    {ocupado ? "Gerando…" : "Adjudicar itens e gerar ordens"}
                  </button>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Gera uma ordem <strong>sugerida</strong> por fornecedor. Aprovação continua em Compras.
                  </p>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  );
}

function NovaCotacao({auth,abrir}:{auth:AbAuth;abrir:(c:Cotacao)=>Promise<void>}){
  const [inicio,setInicio]=useState(hojeISO());
  const [fim,setFim]=useState(inicio);
  const [lista,setLista]=useState<Fornecedor[]>([]);
  const [itens,setItens]=useState<NecessidadePlanejamento[]>([]);
  const [ids,setIds]=useState<string[]>([]);
  const [msg,setMsg]=useState("");
  const [busy,setBusy]=useState(false);
  async function calcular(){
    setBusy(true); setItens([]); setIds([]); setMsg("");
    try{
      const [res,cad]=await Promise.all([listarNecessidadesPlanejamento(auth,{dataInicio:inicio,dataFim:fim}),listarFornecedores(auth)]);
      const comprar=res.necessidades.filter(i=>i.comprar>0);
      if(comprar.some(i=>!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(i.insumoId))){
        setMsg("Vincule ao catálogo antes de cotar: "+comprar.filter(i=>i.insumoId.length!==36).map(i=>i.insumoNome).join(", "));return;
      }
      setLista(cad.filter(f=>f.ativo));
      setItens(comprar);
      setMsg(((res as typeof res & {avisos?:string[]}).avisos??[]).join(" ")+" "+(comprar.length?"Confira quantidades, unidades e convidados antes de criar.":"Sem demanda de compra. Confira os cardápios, previsões e saldos."));
    }catch(e){setMsg(mensagemDoErro(e));}finally{setBusy(false);}
  }
  async function criar(){
    setBusy(true);
    try{
      const c=await criarCotacao(auth,{dataInicio:inicio,dataFim:fim,fornecedorIds:ids,itens:itens.map(i=>({insumoId:i.insumoId,quantidade:i.comprar}))});
      setItens([]);setMsg("Cotação aberta abaixo. Confira os fornecedores antes de enviar.");
      await abrir(c);
    }catch(e){setMsg(mensagemDoErro(e));}finally{setBusy(false);}
  }
  return <fieldset disabled={busy} className="rounded-xl border p-4 text-sm">
    <legend>Demanda do cardápio menos estoque disponível</legend>
    <div className="flex flex-wrap gap-3"><label>De <input type="date" value={inicio} onChange={e=>{setInicio(e.target.value);setItens([]);}}/></label>
    <label>Até <input type="date" value={fim} onChange={e=>{setFim(e.target.value);setItens([]);}}/></label>
    <button type="button" className="rounded border px-3" disabled={!inicio||fim<inicio} onClick={()=>void calcular()}>Calcular demanda</button></div>
    {msg && <p role="status">{msg}</p>}
    {!!itens.length && <><div className="my-3 max-h-52 overflow-auto">{itens.map(i=><p key={i.insumoId}>{i.insumoNome} · {i.comprar} {i.unidade}</p>)}</div>
      {lista.map(f=><label className="mr-3 inline-flex gap-1" key={f.id}><input type="checkbox" checked={ids.includes(f.id)} onChange={e=>setIds(e.target.checked?[...ids,f.id]:ids.filter(id=>id!==f.id))}/>{f.nome}</label>)}
      <button type="button" className="block rounded bg-primary px-3 py-2 text-primary-foreground" disabled={!ids.length} onClick={()=>void criar()}>Preparar cotação</button></>}
  </fieldset>;
}
