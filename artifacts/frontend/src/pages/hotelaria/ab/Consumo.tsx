import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, formatarHorario, formatarMoeda, formatarNumero, mensagemApi, somarDias, hojeISO } from "@/lib/ab/http";
import { AbPage, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

type Movimento = { id: string; insumoId: string; locationId: string; tipo: string; direcao: string; quantidade: string; unidade: string; valor: string | null; motivo: string | null; createdAt: string; referencia: string | null };
type Insumo = { id: string; nome: string };

const TIPOS_CONSUMO = ["consumo", "saida_producao", "requisicao", "semiacabado", "descarte"];

export default function Consumo() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [tenantId, token]);
  const [inicio, setInicio] = useState(somarDias(hojeISO(), -6));
  const [fim, setFim] = useState(hojeISO());
  const [movimentos, setMovimentos] = useState<Movimento[]>([]);
  const [insumos, setInsumos] = useState<Insumo[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      const [mov, saldos] = await Promise.all([
        abFetch<{ movimentos: Movimento[] }>(auth, `/estoque/movimentos?limite=400&dataInicio=${inicio}&dataFim=${fim}`),
        abFetch<{ saldos: Array<{ insumoId: string; insumoNome: string }> }>(auth, "/estoque/saldos"),
      ]);
      setMovimentos(mov.movimentos.filter((item) => TIPOS_CONSUMO.includes(item.tipo)));
      const unicos = new Map<string, Insumo>();
      for (const saldo of saldos.saldos) unicos.set(saldo.insumoId, { id: saldo.insumoId, nome: saldo.insumoNome });
      setInsumos([...unicos.values()]);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId]);

  const porInsumo = useMemo(() => {
    const mapa = new Map<string, { nome: string; unidade: string; quantidade: number; valor: number }>();
    for (const item of movimentos) {
      const nome = insumos.find((insumo) => insumo.id === item.insumoId)?.nome ?? item.insumoId;
      const atual = mapa.get(item.insumoId) ?? { nome, unidade: item.unidade, quantidade: 0, valor: 0 };
      atual.quantidade += Number(item.quantidade);
      atual.valor += item.valor === null ? 0 : Number(item.valor);
      mapa.set(item.insumoId, atual);
    }
    return [...mapa.values()].sort((a, b) => b.valor - a.valor);
  }, [movimentos, insumos]);

  return (
    <AbPage
      titulo="Consumo de insumos"
      descricao="Saídas de produção, consumo, requisições e descartes registrados no razão de estoque. Cada linha tem tipo, direção, custo e referência."
      erro={erro}
      carregando={carregando && movimentos.length === 0}
    >
      <Card titulo="Período" descricao="O consumo é lido do histórico de movimentos; não é redigitado.">
        <div className="flex flex-wrap items-end gap-3">
          <Campo label="Início"><input type="date" className={inputClass} value={inicio} onChange={(event) => setInicio(event.target.value || inicio)} /></Campo>
          <Campo label="Fim"><input type="date" className={inputClass} value={fim} onChange={(event) => setFim(event.target.value || fim)} /></Campo>
          <button type="button" className="rounded-md border px-3 py-2 text-sm hover:bg-muted" onClick={() => void carregar()}>Consultar</button>
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">Movimentos de saída</p><p className="mt-2 text-2xl font-semibold">{movimentos.length}</p></div>
        <div className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">Insumos consumidos</p><p className="mt-2 text-2xl font-semibold">{porInsumo.length}</p></div>
        <div className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">Valor estimado</p><p className="mt-2 text-2xl font-semibold">{formatarMoeda(porInsumo.reduce((soma, item) => soma + item.valor, 0))}</p></div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card titulo="Consolidado por insumo" descricao="Ordenado pelo maior valor consumido.">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="p-2">Insumo</th><th className="p-2">Quantidade</th><th className="p-2">Valor</th></tr></thead>
            <tbody>
              {porInsumo.map((item) => <tr key={item.nome} className="border-t"><td className="p-2">{item.nome}</td><td className="p-2 tabular-nums">{formatarNumero(item.quantidade, 3)} {item.unidade}</td><td className="p-2 tabular-nums">{formatarMoeda(item.valor)}</td></tr>)}
              {porInsumo.length === 0 && <TabelaVazia colunas={3} mensagem="Nenhum consumo no período." />}
            </tbody>
          </table>
        </Card>
        <Card titulo="Movimentos" descricao="Histórico auditável; a reversão é registrada como novo movimento.">
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr><th className="p-2">Data</th><th className="p-2">Tipo</th><th className="p-2">Quantidade</th><th className="p-2">Motivo</th></tr></thead>
              <tbody>
                {movimentos.map((item) => (
                  <tr key={item.id} className="border-t">
                    <td className="p-2">{formatarHorario(item.createdAt)}</td>
                    <td className="p-2">{item.tipo}</td>
                    <td className="p-2 tabular-nums">{formatarNumero(Number(item.quantidade), 3)} {item.unidade}</td>
                    <td className="p-2 text-xs text-muted-foreground">{item.motivo ?? item.referencia ?? "—"}</td>
                  </tr>
                ))}
                {movimentos.length === 0 && <TabelaVazia colunas={4} mensagem="Nenhum movimento no período." />}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </AbPage>
  );
}
