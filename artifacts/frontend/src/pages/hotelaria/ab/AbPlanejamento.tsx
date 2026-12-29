import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import RestaurantModulesNav from "../RestaurantModulesNav";
import { useAuth } from "@/contexts/AuthContext";
import {
  listarNecessidadesPlanejamento,
  mensagemDoErro,
  type AbAuth,
  type RespostaPlanejamento,
} from "@/lib/ab/client";
import { formatarQuantidadeCompra } from "@/lib/ab/unidades-compra";
import { formatarDataBR, hojeISO } from "@/lib/ab/datas";
import { nomeRefeicao, useServicosRefeicao } from "@/lib/ab/servicos";
import { somarDias } from "@/lib/ab/http";

const CHAVE_SELECAO = "ab:selecao-compra";

export default function AbPlanejamento() {
  const [, navegar] = useLocation();
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);
  const [inicio, setInicio] = useState(hojeISO());
  const [fim, setFim] = useState(somarDias(hojeISO(), 6));
  const { servicos } = useServicosRefeicao(auth);
  const [dados, setDados] = useState<RespostaPlanejamento | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pedido = useRef(0);
  const carregar = useCallback(async () => {
    const versao=++pedido.current;
    setBusy(false);
    setDados(null);
    setErro(null);
    if (!tenantId || !token) return;
    if (!inicio || !fim || inicio>fim) {
      setErro("Informe as duas datas com o fim igual ou posterior ao início.");
      return;
    }
    setBusy(true);
    try {
      const resposta = await listarNecessidadesPlanejamento(auth, {
        dataInicio: inicio,
        dataFim: fim,
      });
      if (pedido.current===versao) setDados(resposta);
    } catch (falha) {
      if (pedido.current===versao) setErro(mensagemDoErro(falha));
    } finally {
      if (pedido.current===versao) setBusy(false);
    }
  }, [auth, fim, inicio, tenantId, token]);

  useEffect(() => { void carregar(); return ()=>{pedido.current++;}; }, [carregar]);

  function revisarCompras() {
    const ocorrencias = (dados?.dias ?? []).map((dia) => ({ data: dia.data, servico: dia.servico, cardapioId:dia.cardapioId }));
    const datas = [...new Set((dados?.dias ?? []).map((dia) => dia.data))].sort();
    if (datas.length === 0 || ocorrencias.length === 0) {
      setErro("Não há serviços com cardápio no período para revisar.");
      return;
    }
    try {
      window.sessionStorage.setItem(CHAVE_SELECAO, JSON.stringify({ escopo: JSON.stringify([tenantId, user?.id]), datas, ocorrencias }));
    } catch {
      setErro("O navegador bloqueou a seleção. Permita o armazenamento nesta aba e tente novamente.");
      return;
    }
    navegar("/hotelaria/restaurante/revisar-selecao");
  }

  const faltas = (dados?.necessidades ?? []).filter((item) => item.comprar > 0);

  return (
    <main className="w-full min-w-0 space-y-5 p-4 sm:p-8">
      <RestaurantModulesNav />
      <header>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Hotelaria · A&amp;B</p>
        <h1 className="mt-1 text-2xl font-semibold">Necessidades e compras do período</h1>
        <p className="text-sm text-muted-foreground">
          Consulte necessidades calculadas a partir da ocupação, dos cardápios, das fichas técnicas e do estoque. A cotação começa na revisão única de compras.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" disabled={busy || (dados?.dias.length ?? 0) === 0} onClick={revisarCompras} className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50">Revisar serviços e cotar</button>
        </div>
      </header>

      {erro && <div role="alert" className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-800 dark:text-red-300">{erro}</div>}
      <section className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
        <label className="text-sm">Início<input type="date" className="mt-1 w-full rounded-md border p-2" value={inicio} onChange={(e) => setInicio(e.target.value)} /></label>
        <label className="text-sm">Fim<input type="date" className="mt-1 w-full rounded-md border p-2" value={fim} onChange={(e) => setFim(e.target.value)} /></label>
        <div className="flex items-end gap-2">
          <button type="button" disabled={busy} onClick={() => void carregar()} className="rounded-md border px-3 py-2 text-sm">{busy?"Calculando…":erro?"Tentar novamente":"Atualizar"}</button>
        </div>
      </section>

      {busy && <p role="status">Calculando necessidades do período…</p>}
      {dados?.avisos?.length ? <details className="rounded border p-3"><summary>Avisos do cálculo ({dados.avisos.length})</summary><ul>{dados.avisos.map((a,i)=><li key={i}>{a}</li>)}</ul></details> : null}
      {dados && !busy && <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border p-4">
          <h2 className="font-semibold">Cardápios e hóspedes no período</h2>
          {(dados?.dias.length ?? 0) === 0 && <p className="mt-2 text-sm text-muted-foreground">Nenhum cardápio com hóspede previsto. Gere a escala do cardápio e aplique os hóspedes.</p>}
          <div className="mt-2 space-y-1 text-sm">
            {dados?.dias.map((dia) => (
              <div key={dia.cardapioId ?? `${dia.data}-${dia.servico}-${dia.menu}`} className="flex justify-between gap-2 border-b py-1">
                <span>{formatarDataBR(dia.data)} · {nomeRefeicao(servicos, dia.servico)} · {dia.menu}</span>
                <strong>{dia.ocupacao} pessoas{dia.adultosEquivalentes != null && dia.adultosEquivalentes !== dia.ocupacao ? ` · ${dia.adultosEquivalentes.toFixed(1)} equivalentes` : ""}</strong>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Necessidades e compras</h2>
            <div className="flex flex-wrap items-end gap-2">
              <span className="text-xs text-muted-foreground">{faltas.length} insumo(s) com falta estimada</span>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Cálculo por porções cadastradas nas fichas e cardápios. As metas em gramas dependem de rendimento final validado. As faltas são estimativas: confirme reservas, pedidos pendentes e saldos antes de comprar.</p>
          {(dados?.necessidades.length ?? 0) === 0 && <p className="mt-2 text-sm text-muted-foreground">Nenhuma necessidade calculada.</p>}
          <div className="mt-2 max-h-[420px] overflow-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left"><th className="py-1">Insumo</th><th>Necessário</th><th>Já retirado</th><th>Retirada pendente</th><th>Disponível</th><th>Comprar</th></tr></thead>
              <tbody>
                {dados?.necessidades.map((item) => (
                  <tr key={JSON.stringify([item.insumoId,item.unidade])} className="border-b">
                    <td className="py-1">
                      {item.insumoNome}
                      {item.categoria ? <span className="block text-xs text-muted-foreground">{item.categoria}{item.subcategoria ? ` · ${item.subcategoria}` : ""}</span> : null}
                      {item.comprados ? <span className="block text-xs text-muted-foreground">{formatarQuantidadeCompra(item.comprados, item.unidade)} de comprados</span> : null}
                    </td>
                    <td>{formatarQuantidadeCompra(item.necessario, item.unidade)}</td>
                    <td>{item.retirado == null ? "—" : formatarQuantidadeCompra(item.retirado, item.unidade)}</td>
                    <td>{item.pendente == null ? "—" : formatarQuantidadeCompra(item.pendente, item.unidade)}</td>
                    <td>{formatarQuantidadeCompra(item.disponivel, item.unidade)}</td>
                    <td className={item.comprar > 0 ? "font-medium text-amber-700 dark:text-amber-300" : ""}>{formatarQuantidadeCompra(item.comprar, item.unidade)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>}
    </main>
  );
}
