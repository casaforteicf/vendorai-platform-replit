import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, formatarDataBR, formatarHorario, formatarNumero, hojeISO, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, botaoPrimarioClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

type Ordem = {
  id: string;
  data: string;
  servico: string;
  fichaNome: string;
  quantidadePlanejada: string;
  unidade: string;
  porcoes: number | null;
  lotes: number | null;
  equipamentoId: string | null;
  inicioPrevisto: string;
  fimPrevisto: string | null;
  status: string;
  prioridade: number;
  quantidadeRealizada: string | null;
  versao: number;
};

type Cronograma = {
  data: string;
  janela: { inicio: string; fim: string; minutos: number };
  ordens: Ordem[];
  equipamentos: Array<{ id: string; nome: string; tipo: string; status: string; capacidadePorCiclo: number | null; minutosOcupados: number; minutosDisponiveis: number; ocupacaoPercentual: number | null; ordens: number }>;
  conflitos: Array<{ equipamentoId: string; etapaA: string; etapaB: string; inicio: string; fim: string }>;
  pendencias: string[];
};

const SERVICOS = [
  ["cafe_manha", "Café da manhã"],
  ["almoco", "Almoço"],
  ["jantar", "Jantar"],
  ["lanche_manha", "Lanche da manhã"],
  ["lanche_tarde", "Lanche da tarde"],
  ["refeitorio", "Refeitório"],
  ["evento", "Eventos"],
] as const;

const PROXIMO: Record<string, string | null> = {
  planejada: "liberada",
  aguardando_insumos: "liberada",
  liberada: "em_preparacao",
  em_preparacao: "em_coccao",
  em_coccao: "em_finalizacao",
  em_finalizacao: "concluida",
};

export default function Producao() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);
  const [data, setData] = useState(hojeISO());
  const [servico, setServico] = useState("almoco");
  const [cronograma, setCronograma] = useState<Cronograma | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [gerando, setGerando] = useState(false);

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      setCronograma(await abFetch<Cronograma>(auth, `/producao/cronograma?data=${data}`));
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId, data]);

  async function gerar() {
    setGerando(true);
    setErro(null);
    setAviso(null);
    try {
      const resultado = await abFetch<{ ordensCriadas: number; pendencias: string[] }>(auth, "/producao/gerar", {
        method: "POST",
        body: JSON.stringify({ data, servico }),
      });
      setAviso(`${resultado.ordensCriadas} ordem(ns) criada(s).${resultado.pendencias.length ? ` ${resultado.pendencias.length} pendência(s) registrada(s).` : ""}`);
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setGerando(false);
    }
  }

  async function avancar(ordem: Ordem) {
    const proximo = PROXIMO[ordem.status];
    if (!proximo) return;
    setErro(null);
    try {
      await abFetch(auth, `/producao/ordens/${ordem.id}/status`, { method: "PATCH", body: JSON.stringify({ status: proximo }) });
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  const ordensDoServico = (cronograma?.ordens ?? []).filter((ordem) => ordem.servico === servico);

  return (
    <AbPage
      titulo="Programação de produção"
      descricao="Transforma demanda e cardápio em ordens com horário retroativo, lotes por capacidade e detecção de conflito de equipamento."
      erro={erro}
      aviso={aviso}
      acoes={<button type="button" className={botaoClass} onClick={() => void carregar()} disabled={carregando}>Atualizar</button>}
    >
      <Card titulo="Dia e serviço" descricao="A geração usa a previsão confirmada e o cardápio ativo. Sem horário de serviço configurado, a API recusa — não inventa horário.">
        <div className="flex flex-wrap items-end gap-3">
          <Campo label="Data"><input type="date" className={inputClass} value={data} onChange={(event) => setData(event.target.value || hojeISO())} /></Campo>
          <Campo label="Serviço">
            <select className={inputClass} value={servico} onChange={(event) => setServico(event.target.value)}>
              {SERVICOS.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
            </select>
          </Campo>
          <button type="button" className={botaoPrimarioClass} onClick={() => void gerar()} disabled={gerando}>Gerar ordens do serviço</button>
        </div>
        {cronograma && <p className="mt-2 text-xs text-muted-foreground">Janela da cozinha: {cronograma.janela.inicio}–{cronograma.janela.fim} ({cronograma.janela.minutos} min). Data: {formatarDataBR(cronograma.data)}.</p>}
      </Card>

      {cronograma && cronograma.pendencias.length > 0 && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm">
          <p className="font-semibold">Conflitos e pendências</p>
          <ul className="mt-1 list-disc pl-5">{cronograma.pendencias.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      )}

      <Card titulo="Ordens do serviço" descricao="Status avança somente na sequência válida; conclusão registra data/hora.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr><th className="p-2">Prato</th><th className="p-2">Início</th><th className="p-2">Fim</th><th className="p-2">Porções</th><th className="p-2">Lotes</th><th className="p-2">Quantidade</th><th className="p-2">Status</th><th className="p-2">Ação</th></tr>
            </thead>
            <tbody>
              {ordensDoServico.map((ordem) => (
                <tr key={ordem.id} className="border-t">
                  <td className="p-2 font-medium">{ordem.fichaNome}</td>
                  <td className="p-2">{formatarHorario(ordem.inicioPrevisto)}</td>
                  <td className="p-2">{formatarHorario(ordem.fimPrevisto)}</td>
                  <td className="p-2 tabular-nums">{ordem.porcoes ?? "—"}</td>
                  <td className="p-2 tabular-nums">{ordem.lotes ?? "—"}</td>
                  <td className="p-2 tabular-nums">{formatarNumero(Number(ordem.quantidadePlanejada), 2)} {ordem.unidade}</td>
                  <td className="p-2">{ordem.status}</td>
                  <td className="p-2">
                    {PROXIMO[ordem.status]
                      ? <button type="button" className={botaoClass} onClick={() => void avancar(ordem)}>→ {PROXIMO[ordem.status]}</button>
                      : <span className="text-xs text-muted-foreground">—</span>}
                  </td>
                </tr>
              ))}
              {ordensDoServico.length === 0 && <TabelaVazia colunas={8} mensagem="Nenhuma ordem para este serviço. Gere a partir do cardápio ou crie manualmente na API." />}
            </tbody>
          </table>
        </div>
      </Card>

      <Card titulo="Capacidade por equipamento" descricao="Ocupação calculada sobre a janela configurada; acima de 100% significa programação maior que a capacidade.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(cronograma?.equipamentos ?? []).map((equipamento) => (
            <div key={equipamento.id} className="rounded-lg border p-3">
              <p className="font-medium">{equipamento.nome}</p>
              <p className="text-xs text-muted-foreground">{equipamento.tipo} · {equipamento.status} · {equipamento.ordens} ordem(ns)</p>
              <p className="mt-2 text-sm tabular-nums">{equipamento.minutosOcupados} / {equipamento.minutosDisponiveis} min</p>
              <div className="mt-2 h-2 w-full rounded-full bg-muted">
                <div className={`h-2 rounded-full ${(equipamento.ocupacaoPercentual ?? 0) > 100 ? "bg-red-500/15" : (equipamento.ocupacaoPercentual ?? 0) > 90 ? "bg-amber-500/15" : "bg-emerald-500/15"}`} style={{ width: `${Math.min(100, equipamento.ocupacaoPercentual ?? 0)}%` }} />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{equipamento.ocupacaoPercentual === null ? "Capacidade não informada" : `${equipamento.ocupacaoPercentual}% da janela`}</p>
            </div>
          ))}
          {(cronograma?.equipamentos ?? []).length === 0 && <p className="text-sm text-muted-foreground">Nenhum equipamento ativo cadastrado. <a className="underline" href="/hotelaria/restaurante/equipamentos">Cadastrar equipamentos</a>.</p>}
        </div>
      </Card>
    </AbPage>
  );
}
