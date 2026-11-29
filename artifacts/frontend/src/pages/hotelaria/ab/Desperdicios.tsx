import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, formatarDataBR, formatarMoeda, formatarNumero, hojeISO, mensagemApi, somarDias } from "@/lib/ab/http";
import { AbPage, botaoClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

type Sobra = { id: string; data: string; insumoNome: string; pesoKg: string; motivo: string; classificacao: string | null; destino: string | null; observacao: string | null };
type RespostaSobras = { sobras: Sobra[]; resumo: { totalRegistros: number; totalKg: number; porMotivo: Record<string, number> } };
type Dashboard = { desperdicio: { kg14: number; serie: Array<{ data: string; kg: number }> }; cmv: { valorMes: number | null }; indicadoresIndisponiveis: string[] };

export default function Desperdicios() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [tenantId, token]);
  const [inicio, setInicio] = useState(somarDias(hojeISO(), -6));
  const [fim, setFim] = useState(hojeISO());
  const [dados, setDados] = useState<RespostaSobras | null>(null);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      const [sobras, dash] = await Promise.all([
        abFetch<RespostaSobras>(auth, `/sobras?dataInicio=${inicio}&dataFim=${fim}&limite=300`),
        abFetch<Dashboard>(auth, "/dashboard"),
      ]);
      setDados(sobras);
      setDashboard(dash);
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

  const serie = dashboard?.desperdicio.serie ?? [];
  const maximo = Math.max(1, ...serie.map((item) => item.kg));
  const porMotivo = Object.entries(dados?.resumo.porMotivo ?? {}).sort((a, b) => b[1] - a[1]);

  return (
    <AbPage
      titulo="Desperdícios"
      descricao="Indicadores de sobra por peso, motivo e período. O custo da perda é informativo: a sobra já está no CMV pelo consumo do insumo."
      erro={erro}
      carregando={carregando && !dados}
      acoes={<><Link href="/hotelaria/restaurante/sobras" className={botaoClass}>Registrar sobra</Link><Link href="/hotelaria/restaurante/qualidade" className={botaoClass}>Avaliar qualidade</Link></>}
    >
      <Card titulo="Período" descricao="Registros de sobra por data; a meta de desperdício é configurável em Parâmetros.">
        <div className="flex flex-wrap items-end gap-3">
          <Campo label="Início"><input type="date" className={inputClass} value={inicio} onChange={(event) => setInicio(event.target.value || inicio)} /></Campo>
          <Campo label="Fim"><input type="date" className={inputClass} value={fim} onChange={(event) => setFim(event.target.value || fim)} /></Campo>
          <button type="button" className={botaoClass} onClick={() => void carregar()}>Consultar</button>
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">Peso no período</p><p className="mt-2 text-2xl font-semibold">{formatarNumero(dados?.resumo.totalKg ?? null, 3)} kg</p></div>
        <div className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">Registros</p><p className="mt-2 text-2xl font-semibold">{dados?.resumo.totalRegistros ?? 0}</p></div>
        <div className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">CMV do mês</p><p className="mt-2 text-2xl font-semibold">{formatarMoeda(dashboard?.cmv.valorMes ?? null)}</p><p className="text-xs text-muted-foreground">Percentual sobre CMV fica não apurado sem receita</p></div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card titulo="Peso por dia (14 dias)" descricao="Barras proporcionais ao maior dia; dia sem registro aparece vazio.">
          <div className="flex h-40 items-end gap-1">
            {serie.map((item) => (
              <div key={item.data} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                <div className="w-full rounded-t bg-amber-500/15/70" style={{ height: `${Math.max(2, (item.kg / maximo) * 100)}%` }} title={`${formatarDataBR(item.data)}: ${item.kg} kg`} />
                <span className="text-[10px] text-muted-foreground">{item.data.slice(8, 10)}</span>
              </div>
            ))}
          </div>
        </Card>
        <Card titulo="Peso por motivo" descricao="Motivo vem do registro original; a classificação detalhada é feita na Qualidade.">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="p-2">Motivo</th><th className="p-2">Peso (kg)</th></tr></thead>
            <tbody>
              {porMotivo.map(([motivo, kg]) => <tr key={motivo} className="border-t"><td className="p-2">{motivo}</td><td className="p-2 tabular-nums">{formatarNumero(kg, 3)}</td></tr>)}
              {porMotivo.length === 0 && <TabelaVazia colunas={2} mensagem="Nenhuma sobra no período." />}
            </tbody>
          </table>
        </Card>
      </div>

      <Card titulo="Registros de sobra" descricao="Cada registro mantém a origem e a destinação aprovada.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="p-2">Data</th><th className="p-2">Insumo</th><th className="p-2">Peso (kg)</th><th className="p-2">Motivo</th><th className="p-2">Classificação</th><th className="p-2">Destino</th></tr></thead>
            <tbody>
              {(dados?.sobras ?? []).map((item) => (
                <tr key={item.id} className="border-t">
                  <td className="p-2">{formatarDataBR(item.data)}</td>
                  <td className="p-2">{item.insumoNome}</td>
                  <td className="p-2 tabular-nums">{formatarNumero(Number(item.pesoKg), 3)}</td>
                  <td className="p-2">{item.motivo}</td>
                  <td className="p-2">{item.classificacao ?? "Não classificada"}</td>
                  <td className="p-2">{item.destino ?? "Pendente"}</td>
                </tr>
              ))}
              {(dados?.sobras ?? []).length === 0 && <TabelaVazia colunas={6} mensagem="Nenhuma sobra registrada no período." />}
            </tbody>
          </table>
        </div>
      </Card>
    </AbPage>
  );
}
