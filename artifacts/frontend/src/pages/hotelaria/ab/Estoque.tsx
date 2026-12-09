import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { salvarPoliticaEstoque, type AbAuth } from "@/lib/ab/client";
import { abFetch, formatarDataBR, formatarMoeda, formatarNumero, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, botaoPrimarioClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

type Posicao = { id: string; code: string | null; name: string; kind: string; active: boolean; insumosComSaldo: number; valorEstimado: number; insumosSemPreco: number };
type Saldo = { locationId: string; insumoId: string; insumoNome: string; unidade: string; quantidade: number; reservado: number; disponivel: number; estoqueMinimo: number | null; precoUnitario: number | null; valor: number | null };
type Avaliacao = { id: string; data: string; valorTotal: string; origem: string; locationId: string | null };

export default function Estoque() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);
  const [posicoes, setPosicoes] = useState<Posicao[]>([]);
  const [saldos, setSaldos] = useState<Saldo[]>([]);
  const [avaliacoes, setAvaliacoes] = useState<Avaliacao[]>([]);
  const [totalValor, setTotalValor] = useState(0);
  const [semPreco, setSemPreco] = useState(0);
  const [locationId, setLocationId] = useState("");
  const [busca, setBusca] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [politica, setPolitica] = useState<Record<string, { minimo: string; ponto: string; lead: string }>>({});
  const [salvandoPolitica, setSalvandoPolitica] = useState<string | null>(null);

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      const [pos, sal, ava] = await Promise.all([
        abFetch<{ posicoes: Posicao[] }>(auth, "/estoque/posicoes"),
        abFetch<{ saldos: Saldo[]; totalValor: number; semPreco: number }>(auth, `/estoque/saldos${locationId ? `?locationId=${locationId}` : ""}`),
        abFetch<{ avaliacoes: Avaliacao[] }>(auth, "/estoque/avaliacoes"),
      ]);
      setPosicoes(pos.posicoes);
      setSaldos(sal.saldos);
      setTotalValor(sal.totalValor);
      setSemPreco(sal.semPreco);
      setAvaliacoes(ava.avaliacoes);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId, locationId]);

  /**
   * Um insumo pode ter saldo em várias posições: a política de reposição é do
   * insumo, não da posição. Deduplica para não editar o mesmo insumo 3 vezes.
   */
  const insumosPolitica = useMemo(() => {
    const vistos = new Map<string, { insumoId: string; insumoNome: string; unidade: string; minimoAtual: number | null }>();
    for (const saldo of saldos) {
      if (vistos.has(saldo.insumoId)) continue;
      vistos.set(saldo.insumoId, {
        insumoId: saldo.insumoId,
        insumoNome: saldo.insumoNome,
        unidade: saldo.unidade,
        minimoAtual: saldo.estoqueMinimo,
      });
    }
    return [...vistos.values()].sort((a, b) => a.insumoNome.localeCompare(b.insumoNome));
  }, [saldos]);

  function linhaPolitica(insumoId: string) {
    return politica[insumoId] ?? { minimo: "", ponto: "", lead: "" };
  }

  async function salvarPolitica(insumoId: string) {
    setErro(null);
    setAviso(null);
    const linha = linhaPolitica(insumoId);
    const numero = (texto: string) => {
      const limpo = texto.trim().replace(",", ".");
      if (!limpo) return undefined;
      const valor = Number(limpo);
      return Number.isFinite(valor) ? valor : undefined;
    };
    setSalvandoPolitica(insumoId);
    try {
      await salvarPoliticaEstoque(auth, insumoId, {
        estoqueMinimo: numero(linha.minimo),
        pontoPedido: numero(linha.ponto),
        leadTimeDias: numero(linha.lead),
      });
      setAviso("Política de reposição salva. O motor de compra usa estes limites.");
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setSalvandoPolitica(null);
    }
  }

  const saldosVisiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (!termo) return saldos;
    return saldos.filter((saldo) => saldo.insumoNome.toLowerCase().includes(termo));
  }, [busca, saldos]);

  async function avaliar() {
    setErro(null);
    setAviso(null);
    try {
      await abFetch(auth, "/estoque/avaliacoes", { method: "POST", body: JSON.stringify({}) });
      setAviso("Avaliação de estoque registrada. Ela é usada como estoque final do CMV na data.");
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  return (
    <AbPage
      titulo="Estoque e posições"
      descricao="Saldo por insumo e posição (fonte: ab_estoque_insumos), com reservas ativas e valor estimado. Posições vêm do cadastro oficial do hotel."
      erro={erro}
      aviso={aviso}
      carregando={carregando && saldos.length === 0}
      acoes={<><button type="button" className={botaoPrimarioClass} onClick={() => void avaliar()}>Registrar avaliação de estoque</button><Link href="/hotelaria/restaurante/transferencias" className={botaoClass}>Transferir</Link></>}
    >
      <Card titulo="Posições do hotel" descricao="Posição física não é centro de custo: aqui é onde o insumo está, não quem paga.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {posicoes.map((posicao) => (
            <button
              key={posicao.id}
              type="button"
              onClick={() => setLocationId(locationId === posicao.id ? "" : posicao.id)}
              className={`rounded-lg border p-3 text-left ${locationId === posicao.id ? "border-primary bg-primary/5" : "hover:bg-muted"}`}
            >
              <p className="font-medium">{posicao.name}</p>
              <p className="text-xs text-muted-foreground">{posicao.kind} · {posicao.insumosComSaldo} insumo(s)</p>
              <p className="mt-1 text-sm tabular-nums">{formatarMoeda(posicao.valorEstimado)}</p>
              {posicao.insumosSemPreco > 0 && <p className="text-xs text-amber-700 dark:text-amber-300">{posicao.insumosSemPreco} sem preço</p>}
              {!posicao.active && <p className="text-xs text-red-700 dark:text-red-300">Inativa</p>}
            </button>
          ))}
          {posicoes.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma posição cadastrada no estoque do hotel.</p>}
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">Valor do estoque {locationId ? "(posição)" : "(consolidado)"}</p><p className="mt-2 text-2xl font-semibold">{formatarMoeda(totalValor)}</p></div>
        <div className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">Insumos sem preço</p><p className="mt-2 text-2xl font-semibold">{formatarNumero(semPreco)}</p><p className="text-xs text-muted-foreground">Fora da avaliação até precificar</p></div>
        <div className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">Última avaliação registrada</p><p className="mt-2 text-lg font-semibold">{avaliacoes[0] ? `${formatarDataBR(avaliacoes[0].data)} · ${formatarMoeda(Number(avaliacoes[0].valorTotal))}` : "Nenhuma"}</p></div>
      </div>

      <Card titulo="Saldos por insumo" descricao="Disponível = quantidade − reservas ativas. Item com saldo abaixo do mínimo aparece destacado.">
        <div className="mb-3 max-w-sm">
          <label className="text-xs text-muted-foreground" htmlFor="busca-saldos">
            Buscar insumo
          </label>
          <input
            id="busca-saldos"
            value={busca}
            onChange={(event) => setBusca(event.target.value)}
            placeholder="Ex.: arroz"
            className={`${inputClass} mt-1`}
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="p-2">Insumo</th><th className="p-2">Unidade</th><th className="p-2">Saldo</th><th className="p-2">Reservado</th><th className="p-2">Disponível</th><th className="p-2">Preço</th><th className="p-2">Valor</th></tr></thead>
            <tbody>
              {saldosVisiveis.map((saldo) => (
                <tr key={`${saldo.locationId}-${saldo.insumoId}`} className={`border-t ${saldo.estoqueMinimo !== null && saldo.disponivel < saldo.estoqueMinimo ? "bg-amber-500/10" : ""}`}>
                  <td className="p-2 font-medium">{saldo.insumoNome}</td>
                  <td className="p-2">{saldo.unidade}</td>
                  <td className="p-2 tabular-nums">{formatarNumero(saldo.quantidade, 3)}</td>
                  <td className="p-2 tabular-nums">{formatarNumero(saldo.reservado, 3)}</td>
                  <td className="p-2 tabular-nums">{formatarNumero(saldo.disponivel, 3)}</td>
                  <td className="p-2 tabular-nums">{saldo.precoUnitario === null ? "Sem preço" : formatarMoeda(saldo.precoUnitario)}</td>
                  <td className="p-2 tabular-nums">{formatarMoeda(saldo.valor)}</td>
                </tr>
              ))}
              {saldosVisiveis.length === 0 && (
                <TabelaVazia
                  colunas={7}
                  mensagem={busca ? `Nenhum insumo com "${busca}".` : "Nenhum saldo de insumo nesta posição/filtro."}
                />
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card
        titulo="Política de reposição"
        descricao="Estoque mínimo, ponto de pedido e prazo de entrega por insumo. Sem ponto de pedido o motor de compra não sugere nada."
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="p-2">Insumo</th>
                <th className="p-2">Mínimo</th>
                <th className="p-2">Ponto de pedido</th>
                <th className="p-2">Prazo (dias)</th>
                <th className="p-2"></th>
              </tr>
            </thead>
            <tbody>
              {insumosPolitica.map((insumo) => {
                const linha = linhaPolitica(insumo.insumoId);
                const ocupado = salvandoPolitica === insumo.insumoId;
                return (
                  <tr key={insumo.insumoId} className="border-t">
                    <td className="p-2 font-medium">
                      {insumo.insumoNome}
                      <span className="ml-1 text-xs text-muted-foreground">({insumo.unidade})</span>
                    </td>
                    <td className="p-2">
                      <input
                        className={`${inputClass} w-28`}
                        inputMode="decimal"
                        value={linha.minimo}
                        placeholder={insumo.minimoAtual === null ? "" : String(insumo.minimoAtual)}
                        onChange={(event) => setPolitica((atual) => ({ ...atual, [insumo.insumoId]: { ...linha, minimo: event.target.value } }))}
                        aria-label={`Estoque mínimo de ${insumo.insumoNome}`}
                      />
                    </td>
                    <td className="p-2">
                      <input
                        className={`${inputClass} w-28`}
                        inputMode="decimal"
                        value={linha.ponto}
                        onChange={(event) => setPolitica((atual) => ({ ...atual, [insumo.insumoId]: { ...linha, ponto: event.target.value } }))}
                        aria-label={`Ponto de pedido de ${insumo.insumoNome}`}
                      />
                    </td>
                    <td className="p-2">
                      <input
                        className={`${inputClass} w-20`}
                        inputMode="numeric"
                        value={linha.lead}
                        onChange={(event) => setPolitica((atual) => ({ ...atual, [insumo.insumoId]: { ...linha, lead: event.target.value } }))}
                        aria-label={`Prazo de entrega de ${insumo.insumoNome}`}
                      />
                    </td>
                    <td className="p-2 text-right">
                      <button type="button" className={botaoClass} disabled={ocupado} onClick={() => void salvarPolitica(insumo.insumoId)}>
                        {ocupado ? "Salvando…" : "Salvar"}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {insumosPolitica.length === 0 && (
                <TabelaVazia colunas={5} mensagem="Sem saldo de insumo para configurar política." />
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card titulo="Avaliações de estoque" descricao="O CMV real usa a avaliação mais recente até a data inicial e a mais recente até a final.">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="p-2">Data</th><th className="p-2">Valor</th><th className="p-2">Origem</th></tr></thead>
            <tbody>
              {avaliacoes.map((item) => <tr key={item.id} className="border-t"><td className="p-2">{formatarDataBR(item.data)}</td><td className="p-2 tabular-nums">{formatarMoeda(Number(item.valorTotal))}</td><td className="p-2">{item.origem}</td></tr>)}
              {avaliacoes.length === 0 && <TabelaVazia colunas={3} mensagem="Nenhuma avaliação registrada. Registre no fechamento do mês para apurar CMV." />}
            </tbody>
          </table>
        </div>
      </Card>
    </AbPage>
  );
}
