import { resumoEntrega } from "./resumoEntrega";
import { confirmar } from "@/components/ab/Confirmar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import RestaurantModulesNav from "@/pages/hotelaria/RestaurantModulesNav";
import { useAuth } from "@/contexts/AuthContext";
import {
  atualizarItemOrdemCompra,
  atualizarOrdemCompra,
  gerarOrdemCompra,
  gerarOrdemDaNecessidade,
  listarOrdensCompra,
  mensagemDoErro,
  removerItemOrdemCompra,
  type AbAuth,
  type OrdemCompra,
  type OrdemCompraItem,
  type OrdemCompraStatus,
  type ResumoMotorPreditivo,
} from "@/lib/ab/client";
import { formatarDataBR, hojeISO } from "@/lib/ab/datas";

const STATUS: Array<{ valor: OrdemCompraStatus; rotulo: string; classe: string }> = [
  { valor: "sugerida", rotulo: "Sugerida", classe: "bg-amber-500/10 text-amber-900 dark:text-amber-200" },
  { valor: "aprovada", rotulo: "Aprovada", classe: "bg-sky-100 text-sky-900" },
  { valor: "pendente_entrega", rotulo: "Pendente de entrega", classe: "bg-indigo-100 text-indigo-900" },
  { valor: "parcialmente_recebida", rotulo: "Parcialmente recebida", classe: "bg-amber-500/10 text-amber-900 dark:text-amber-200" },
  { valor: "recebida", rotulo: "Recebida", classe: "bg-emerald-500/10 text-emerald-900 dark:text-emerald-200" },
  { valor: "cancelada", rotulo: "Cancelada", classe: "bg-muted text-muted-foreground" },
];

const rotuloStatus = (status: OrdemCompraStatus) =>
  STATUS.find((item) => item.valor === status)?.rotulo ?? status;
/**
 * Estado da COMUNICAÇÃO, separado do estado da ordem. Aprovar ou marcar
 * "pendente de entrega" não avisa o fornecedor — sem integração de despacho,
 * a ordem continua com comunicação não enviada.
 */
function rotuloComunicacao(ordem: OrdemCompra): string {
  const quando = ordem.comunicacaoEm ? ` em ${new Date(ordem.comunicacaoEm).toLocaleString("pt-BR")}` : "";
  const canal = ordem.comunicacaoCanal ? ` por ${ordem.comunicacaoCanal}` : "";
  switch (ordem.comunicacaoStatus) {
    case "enviada":
      return `Comunicação enviada${canal}${quando}`;
    case "confirmada":
      return `Fornecedor confirmou${canal}${quando}`;
    case "falha":
      return `Falha no envio${canal}${quando}`;
    default:
      return "Comunicação não enviada — registro interno";
  }
}

const classeStatus = (status: OrdemCompraStatus) =>
  STATUS.find((item) => item.valor === status)?.classe ?? "bg-muted";

const numero = (valor: string) => {
  const parsed = Number(String(valor).replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
};

export default function OrdensCompra() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);

  const [ordens, setOrdens] = useState<OrdemCompra[]>([]);
  const [filtro, setFiltro] = useState<OrdemCompraStatus | "">("");
  const [selecionada, setSelecionada] = useState<OrdemCompra | null>(null);
  const [dataReferencia, setDataReferencia] = useState(hojeISO());
  const [diasCobertura, setDiasCobertura] = useState("7");
  const [resumo, setResumo] = useState<ResumoMotorPreditivo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [falhaLista, setFalhaLista] = useState<string|null>(null);
  const pedido = useRef(0);
  const [gerando, setGerando] = useState(false);
  const [salvandoItem, setSalvandoItem] = useState<string | null>(null);
  const [mudandoStatus, setMudandoStatus] = useState(false);

  const carregar = useCallback(async () => {
    if (!tenantId || !token) return;
    const versao=++pedido.current;
    setCarregando(true);
    setFalhaLista(null);
    try {
      const lista = await listarOrdensCompra(auth, filtro ? { status: filtro } : {});
      if (pedido.current!==versao) return;
      setOrdens(lista);
      setSelecionada((atual) => {
        if (!atual) return lista[0] ?? null;
        return lista.find((ordem) => ordem.id === atual.id) ?? lista[0] ?? null;
      });
    } catch (falha) {
      if (pedido.current!==versao) return;
      setFalhaLista(mensagemDoErro(falha));
      setOrdens([]);
      setSelecionada(null);
    } finally {
      if (pedido.current===versao) setCarregando(false);
    }
  }, [auth, filtro, tenantId, token]);

  useEffect(() => {
    void carregar();
    return ()=>{ pedido.current++; };
  }, [carregar]);

  function cobertura(): { inicio: string; fim: string } | null {
    const dias = Number(diasCobertura);
    if (!Number.isInteger(dias) || dias <= 0 || dias>365) {
      setErro("Informe de 1 a 365 dias inteiros de cobertura.");
      return null;
    }
    const inicio = dataReferencia || hojeISO();
    const fim = new Date(`${inicio}T12:00:00Z`);
    fim.setUTCDate(fim.getUTCDate() + Math.round(dias) - 1);
    return { inicio, fim: fim.toISOString().slice(0, 10) };
  }

  /** Caminho principal: necessidade do cardápio × previsão − estoque. */
  async function gerarPorCardapio() {
    setErro(null);
    setAviso(null);
    setResumo(null);
    const periodo = cobertura();
    if (!periodo) return;

    setGerando(true);
    try {
      const resultado = await gerarOrdemDaNecessidade(auth, {
        dataInicio: periodo.inicio,
        dataFim: periodo.fim,
      });
      setSelecionada(resultado.ordem);
      setAviso(
        [
          resultado.reutilizada
            ? "Ordem já existente para este período — reaproveitada."
            : "Ordem sugerida criada a partir do cardápio para revisão.",
          `${resultado.calculo.itensAComprar} insumo(s) a comprar em ${resultado.calculo.dias} dia(s) de cardápio.`,
          ...resultado.avisos,
        ].join(" "),
      );
      await carregar();
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setGerando(false);
    }
  }

  /** Caminho alternativo: política de estoque mínimo / ponto de pedido. */
  async function gerarPorEstoque() {
    setErro(null);
    setAviso(null);
    setResumo(null);
    const periodo = cobertura();
    if (!periodo) return;

    setGerando(true);
    try {
      const resultado = await gerarOrdemCompra(auth, {
        dataReferencia: periodo.inicio,
        diasCobertura: Number(diasCobertura),
      });
      setResumo(resultado.resumo);
      if (resultado.ordem) {
        setSelecionada(resultado.ordem);
        setAviso("Ordem de compra disponível para revisão.");
      } else {
        setAviso(
          "Nenhum insumo abaixo do ponto de pedido. Configure a política de reposição em Estoque e registre consumo para o motor ter base.",
        );
      }
      await carregar();
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setGerando(false);
    }
  }

  async function mudarStatus(ordem: OrdemCompra, status: OrdemCompraStatus) {
    // H08: o controle fica bloqueado durante a requisição. Duas solicitações
    // concorrentes do mesmo clique não podem gerar duas alterações.
    if (mudandoStatus) return;
    if (status === "cancelada" && !(await confirmar(`Confirmar status "${rotuloStatus(status)}"?`))) return;
    setMudandoStatus(true);
    setErro(null);
    try {
      const atualizada = await atualizarOrdemCompra(auth, ordem.id, { status });
      setSelecionada(atualizada);
      setAviso(`Ordem marcada como ${rotuloStatus(status).toLowerCase()}.`);
      await carregar();
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setMudandoStatus(false);
    }
  }

  async function salvarItem(ordem: OrdemCompra, item: OrdemCompraItem, campo: "quantidade" | "custoEstimado", valor: string) {
    if (ordem.status !== "sugerida") return;
    const parsed = valor.trim() === "" ? null : numero(valor);
    if (campo === "quantidade" && (!parsed || parsed <= 0)) {
      setErro("A quantidade precisa ser maior que zero.");
      return;
    }
    if (campo === "custoEstimado" && parsed !== null && parsed < 0) {
      setErro("O custo não pode ser negativo.");
      return;
    }
    setSalvandoItem(item.id);
    setErro(null);
    try {
      const atualizada = await atualizarItemOrdemCompra(auth, ordem.id, item.id, {
        [campo]: parsed,
      });
      setSelecionada(atualizada);
      await carregar();
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setSalvandoItem(null);
    }
  }

  async function removerItem(ordem: OrdemCompra, item: OrdemCompraItem) {
    if (!(await confirmar(`Remover "${item.insumoNome}" da ordem?`))) return;
    setErro(null);
    try {
      const atualizada = await removerItemOrdemCompra(auth, ordem.id, item.id);
      setSelecionada(atualizada);
      await carregar();
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    }
  }

  const chegadas = ordens
    .filter((ordem) => ["aprovada", "pendente_entrega", "parcialmente_recebida"].includes(ordem.status))
    .map((ordem) => ({ ...ordem, resumo: resumoEntrega(ordem.itens) }))
    .filter((ordem) => ordem.resumo.pendentes > 0)
    .sort((a, b) => String(a.dataEntregaPrevista ?? "9999").localeCompare(String(b.dataEntregaPrevista ?? "9999")));

  const totalEstimado = (ordem: OrdemCompra) => {
    const comCusto=ordem.itens.filter(i=>Number(i.custoEstimado)>0);
    if (!comCusto.length) return "Custo não apurado";
    const valor=comCusto.reduce((soma, item) => {
      const custo = item.custoEstimado ? Number(item.custoEstimado) : 0;
      return soma + Number(item.quantidade) * custo;
    }, 0);
    return (comCusto.length===ordem.itens.length?"Estimado ":"Parcial ")+valor.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
  };

  const pendenciasAprovacao = selecionada
    ? [
        ...(!selecionada.fornecedor?.trim() ? ["fornecedor"] : []),
        ...(!selecionada.dataEntregaPrevista ? ["data prevista de entrega"] : []),
        ...(selecionada.itens.length === 0 ? ["itens"] : []),
        ...(selecionada.itens.some((item) => item.custoEstimado == null || Number(item.custoEstimado) <= 0) ? ["custo positivo em todos os itens"] : []),
      ]
    : [];

  return (
    <main className="space-y-5 p-4 md:p-6">
      <RestaurantModulesNav />
      <header>
        <h1 className="text-2xl font-semibold">Ordens de compra · A&amp;B</h1>
        <p className="text-sm text-muted-foreground">
          Gere pelo cardápio ou pelo estoque mínimo. Revise e aprove a ordem antes da entrega. O estoque só muda no recebimento.
        </p>
      </header>

      {erro && <div role="alert" className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-800 dark:text-red-300">{erro}</div>}
      {aviso && <div role="status" className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-800 dark:text-emerald-300">{aviso}</div>}

      <section className="flex flex-wrap items-end gap-3 rounded-lg border p-4">
        <label className="text-sm">
          Data de referência
          <input type="date" className="mt-1 block rounded-md border p-2" value={dataReferencia} onChange={(event) => setDataReferencia(event.target.value)} />
        </label>
        <label className="text-sm">
          Dias de cobertura
          <input type="number" min="1" max="365" className="mt-1 block w-32 rounded-md border p-2" value={diasCobertura} onChange={(event) => setDiasCobertura(event.target.value)} />
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <button type="button" disabled={gerando || carregando || !!falhaLista} className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-60" onClick={() => void gerarPorCardapio()}>
            {gerando ? "Gerando..." : "Gerar pelo cardápio"}
          </button>
          <button type="button" disabled={gerando || carregando || !!falhaLista} className="rounded-md border px-3 py-2 text-sm" onClick={() => void gerarPorEstoque()}>
            Gerar pelo estoque mínimo
          </button>
        </div>
        <label className="text-sm">
          Filtrar status
          <select className="mt-1 block rounded-md border p-2" value={filtro} onChange={(event) => setFiltro(event.target.value as OrdemCompraStatus | "")}>
            <option value="">Todos</option>
            {STATUS.map((item) => <option key={item.valor} value={item.valor}>{item.rotulo}</option>)}
          </select>
        </label>
      </section>

      {resumo && (
        <section className="rounded-md border bg-muted/30 p-3 text-sm">
          <strong>Motor preditivo:</strong> {resumo.itensGerados} item(ns) em {resumo.ordensGeradas} ordem(ns) gerada(s);{" "}
          {resumo.ordensJaExistentes} já existente(s). Cobertura até {formatarDataBR(resumo.coberturaFim)}.
          {resumo.erros.length > 0 && <span className="text-red-700 dark:text-red-300"> Falhas: {resumo.erros.map((e) => e.erro).join("; ")}</span>}
        </section>
      )}

      {falhaLista && <div role="alert" className="flex flex-wrap items-center gap-3 rounded border p-3">
        {falhaLista}<button type="button" className="rounded border px-3 py-2" onClick={()=>void carregar()}>Tentar novamente</button>
      </div>}
      {!falhaLista && !carregando && <section className="rounded-lg border bg-muted/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Previsão de chegadas</h2>
          <span className="text-xs text-muted-foreground">{chegadas.length} pedido(s) em aberto</span>
        </div>
        {chegadas.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Nenhuma entrega pendente.</p>
        ) : (
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {chegadas.map((ordem) => {
              return (
                <div key={ordem.id} className="rounded-md border bg-card p-3 text-sm">
                  <p className="font-medium">{ordem.fornecedor ?? "Fornecedor não informado"}</p>
                  <p className="text-xs text-muted-foreground">
                    {ordem.dataEntregaPrevista ? `Entrega prevista: ${ordem.dataEntregaPrevista}` : "Sem data prevista"} · {ordem.status}
                  </p>
                  <p className="text-xs">{ordem.resumo.pendentes} {ordem.resumo.pendentes === 1 ? "item pendente" : "itens pendentes"} · {ordem.resumo.quantidades}</p>
                </div>
              );
            })}
          </div>
        )}
      </section>}

      <section className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-2 rounded-lg border p-4 lg:col-span-1">
          <h2 className="font-semibold">Ordens</h2>
          {carregando && <p className="text-sm text-muted-foreground">Carregando...</p>}
          {!falhaLista && !carregando && ordens.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma ordem encontrada.</p>}
          <div className="max-h-[520px] space-y-2 overflow-auto pr-1">
            {ordens.map((ordem) => (
              <button
                type="button"
                key={ordem.id}
                onClick={() => setSelecionada(ordem)}
                className={`w-full rounded-md border p-3 text-left text-sm ${selecionada?.id === ordem.id ? "ring-2 ring-primary" : ""}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span title={ordem.id}><strong>OC-{ordem.id.slice(0,8).toUpperCase()}</strong> · {formatarDataBR(ordem.coberturaInicio)} → {formatarDataBR(ordem.coberturaFim)}</span>
                  <span className={`rounded px-2 py-0.5 text-xs ${classeStatus(ordem.status)}`}>{rotuloStatus(ordem.status)}</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {ordem.itens.length} item(ns) · {totalEstimado(ordem)}
                </p>
                <p className={`mt-1 text-xs ${ordem.comunicacaoStatus && ordem.comunicacaoStatus !== "nao_enviada" ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300"}`}>
                  {rotuloComunicacao(ordem)}
                </p>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3 rounded-lg border p-4 lg:col-span-2">
          {!selecionada && <p className="text-sm text-muted-foreground">Selecione uma ordem para revisar.</p>}
          {selecionada && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-medium">
                    {formatarDataBR(selecionada.coberturaInicio)} → {formatarDataBR(selecionada.coberturaFim)}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {rotuloStatus(selecionada.status)} · {selecionada.itens.length} item(ns) · {totalEstimado(selecionada)}
                    <span className="mt-1 block text-xs font-normal text-muted-foreground">{rotuloComunicacao(selecionada)}</span>
                    {selecionada.observacao ? ` · ${selecionada.observacao}` : ""}
                  </p>
                  <p className="mt-1 max-w-xl text-xs text-muted-foreground">
                    "Pendente de entrega" é uma alteração manual de status: não envia WhatsApp nem e-mail ao
                    fornecedor. O despacho com registro de envio acontece em{" "}
                    <Link href="/hotelaria/restaurante/cotacoes" className="underline">Cotações</Link>.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {selecionada.status === "sugerida" && (
                    <button type="button" disabled={mudandoStatus || pendenciasAprovacao.length > 0} title={pendenciasAprovacao.length ? `Complete: ${pendenciasAprovacao.join(", ")}` : undefined} className="rounded-md border px-3 py-2 text-sm disabled:opacity-60" onClick={() => void mudarStatus(selecionada, "aprovada")}>Aprovar</button>
                  )}
                  {selecionada.status === "aprovada" && (
                    <button type="button" disabled={mudandoStatus || pendenciasAprovacao.length > 0} className="rounded-md border px-3 py-2 text-sm disabled:opacity-60" onClick={() => void mudarStatus(selecionada, "pendente_entrega")}>Marcar como pendente de entrega</button>
                  )}
                  {pendenciasAprovacao.length === 0 && ["aprovada", "pendente_entrega", "parcialmente_recebida"].includes(selecionada.status) && (
                    <Link href="/hotelaria/restaurante/recebimento" className="rounded-md border px-3 py-2 text-sm hover:bg-muted">
                      Registrar recebimento
                    </Link>
                  )}
                  {["sugerida", "aprovada", "pendente_entrega", "parcialmente_recebida"].includes(selecionada.status) && (
                    <button type="button" disabled={mudandoStatus} className="rounded-md border px-3 py-2 text-sm disabled:opacity-60" onClick={() => void mudarStatus(selecionada, "cancelada")}>Cancelar</button>
                  )}
                </div>
              </div>

              {!["recebida", "cancelada"].includes(selecionada.status) && pendenciasAprovacao.length > 0 && (
                <p role="status" className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
                  Antes de avançar, confira: {pendenciasAprovacao.join(", ")}.
                </p>
              )}

              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-xs">Fornecedor
                  <input
                    key={`${selecionada.id}-fornecedor`}
                    defaultValue={selecionada.fornecedor ?? ""}
                    disabled={["recebida", "cancelada"].includes(selecionada.status)}
                    className="mt-1 w-full rounded-md border p-1.5 text-sm disabled:bg-muted"
                    onBlur={(event) => {
                      const valor = event.target.value.trim() || null;
                      if (valor !== (selecionada.fornecedor ?? null)) void atualizarOrdemCompra(auth, selecionada.id, { fornecedor: valor }).then(setSelecionada).catch((falha) => setErro(mensagemDoErro(falha)));
                    }}
                  />
                </label>
                <label className="text-xs">Entrega prevista
                  <input
                    key={`${selecionada.id}-entrega`}
                    type="date"
                    defaultValue={selecionada.dataEntregaPrevista ?? ""}
                    disabled={["recebida", "cancelada"].includes(selecionada.status)}
                    className="mt-1 w-full rounded-md border p-1.5 text-sm disabled:bg-muted"
                    onBlur={(event) => {
                      const valor = event.target.value || null;
                      if (valor !== (selecionada.dataEntregaPrevista ?? null)) void atualizarOrdemCompra(auth, selecionada.id, { dataEntregaPrevista: valor }).then(setSelecionada).catch((falha) => setErro(mensagemDoErro(falha)));
                    }}
                  />
                </label>
              </div>

              {selecionada.itens.length === 0 && <p className="text-sm text-muted-foreground">Ordem sem itens.</p>}
              <div className="space-y-2">
                {selecionada.itens.map((item) => (
                  <div key={item.id} className="grid gap-2 rounded-md border p-3 sm:grid-cols-[1fr_120px_140px_120px] sm:items-end">
                    <div>
                      <strong className="text-sm">{item.insumoNome}</strong>
                      <p className="text-xs text-muted-foreground">Unidade base: {item.unidade}</p>
                      <p className="text-xs text-muted-foreground">
                        Recebido: {Number(item.quantidadeRecebida).toLocaleString("pt-BR")} {item.unidade} · Pendente: {resumoEntrega([item]).quantidades || `0 ${item.unidade}`}
                      </p>
                    </div>
                    <label className="text-xs">
                      Quantidade
                      <input
                        key={`${item.id}-${item.quantidade}`}
                        type="number"
                        min="0.001"
                        step="0.001"
                        disabled={selecionada.status !== "sugerida" || salvandoItem === item.id}
                        defaultValue={item.quantidade}
                        className="mt-1 w-full rounded-md border p-1.5 text-sm"
                        onBlur={(event) => {
                          if (Number(event.target.value) !== Number(item.quantidade)) void salvarItem(selecionada, item, "quantidade", event.target.value);
                        }}
                      />
                    </label>
                    <label className="text-xs">
                      Custo estimado (R$)
                      <input
                        key={`${item.id}-${item.custoEstimado ?? ""}`}
                        type="number"
                        min="0"
                        step="0.01"
                        disabled={selecionada.status !== "sugerida" || salvandoItem === item.id}
                        defaultValue={item.custoEstimado ?? ""}
                        className="mt-1 w-full rounded-md border p-1.5 text-sm"
                        onBlur={(event) => {
                          if (Number(event.target.value || 0) !== Number(item.custoEstimado ?? 0)) void salvarItem(selecionada, item, "custoEstimado", event.target.value);
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={selecionada.status !== "sugerida"}
                      className="rounded-md border px-2 py-1.5 text-xs"
                      onClick={() => void removerItem(selecionada, item)}
                    >
                      Remover
                    </button>
                  </div>
                ))}
              </div>
              {selecionada.status !== "sugerida" && (
                <p className="text-xs text-muted-foreground">
                  Itens bloqueados após aprovação. Confira entregas, saldos e envios com o fornecedor antes de corrigir a ordem.
                </p>
              )}
            </>
          )}
        </div>
      </section>
    </main>
  );
}
