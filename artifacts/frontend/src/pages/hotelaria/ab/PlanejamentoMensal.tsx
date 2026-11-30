import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { CalendarRange, ClipboardList, Loader2, Package, RefreshCw, Users } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, botaoPrimarioClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

/**
 * Planejamento mensal: previsão de hóspedes → briefings → cardápio semanal
 * repetido → compras descontando estoque e pedidos em aberto.
 *
 * Nenhum número é inventado: totais vêm do operador, briefings dos parâmetros
 * de adesão e compras das fichas vinculadas ao cardápio.
 */

type Matriz = { id: string; nome: string; servico: string; finalidadeConfirmada: boolean; status: string; resumo: { itens: number; vinculados: number } };

type Compra = {
  insumoId: string | null;
  insumoNome: string;
  unidade: string;
  necessario: number;
  estoque: number;
  pedidosEmAberto: number;
  estoqueSeguranca: number;
  comprar: number;
  mediaDiaria: number;
  diasComDemanda: number;
  porSemana: Array<{ semana: string; quantidade: number }>;
  catalogoPendente: boolean;
};

type Compras = {
  mes: string;
  diasComCardapio: number;
  itens: number;
  semanas: string[];
  porInsumo: Compra[];
  totais: { necessario: number; comprar: number; semCatalogo: number };
  metodo: string;
  avisos: string[];
};

const SERVICOS: Record<string, string> = {
  cafe_manha: "Café da manhã", lanche_manha: "Lanche da manhã", almoco: "Almoço",
  lanche_tarde: "Lanche da tarde", jantar: "Jantar", refeitorio: "Refeitório", evento: "Eventos", outro: "Não confirmado",
};

function mesAtual(): string {
  const agora = new Date();
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}`;
}

function periodoDoMes(mes: string): { inicio: string; fim: string } {
  const [ano, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(ano!, m!, 0)).getUTCDate();
  return { inicio: `${mes}-01`, fim: `${mes}-${String(ultimo).padStart(2, "0")}` };
}

function numero(valor: string): number {
  const n = Number(valor.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export default function PlanejamentoMensal() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [tenantId, token]);

  const [mes, setMes] = useState(mesAtual());
  const [adultos, setAdultos] = useState("");
  const [criancas, setCriancas] = useState("");
  const [uh, setUh] = useState("");
  const [fator, setFator] = useState("1.3");
  const [matrizes, setMatrizes] = useState<Matriz[]>([]);
  const [matrizId, setMatrizId] = useState("");
  const [compras, setCompras] = useState<Compras | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !tenantId) return;
    void abFetch<{ matrizes: Matriz[] }>(auth, "/cardapios/matrizes")
      .then((resposta) => {
        const confirmadas = resposta.matrizes.filter((matriz) => matriz.finalidadeConfirmada);
        setMatrizes(confirmadas);
        if (confirmadas[0]) setMatrizId(confirmadas[0].id);
      })
      .catch(() => setMatrizes([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId]);

  async function executar(nome: string, acao: () => Promise<string>) {
    setErro(null);
    setAviso(null);
    setOcupado(nome);
    try {
      setAviso(await acao());
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setOcupado(null);
    }
  }

  async function salvarPrevisao() {
    await executar("previsao", async () => {
      const resposta = await abFetch<{ gravados: number; preservados: number; totais: { pessoas: number } }>(auth, "/planejamento/previsao-mensal", {
        method: "POST",
        body: JSON.stringify({
          mes,
          adultos: Math.round(numero(adultos)),
          criancas: Math.round(numero(criancas)),
          uh: uh.trim() ? Math.round(numero(uh)) : null,
          fatorFimSemana: numero(fator) || 1.3,
          sobrescrever: false,
        }),
      });
      return `Previsão salva: ${resposta.gravados} dia(s), ${resposta.totais.pessoas} hóspedes; ${resposta.preservados} dia(s) preservado(s).`;
    });
  }

  async function gerarBriefings() {
    await executar("briefings", async () => {
      const { inicio, fim } = periodoDoMes(mes);
      const resposta = await abFetch<{ criadas: number; preservadas: number; semDados: number; avisos: string[] }>(auth, "/planejamento/briefings-periodo", {
        method: "POST",
        body: JSON.stringify({ dataInicio: inicio, dataFim: fim, sobrescrever: false }),
      });
      return `Briefings: ${resposta.criadas} criado(s), ${resposta.preservadas} preservado(s), ${resposta.semDados} dia(s) sem previsão.${resposta.avisos.length ? ` ${resposta.avisos.join(" ")}` : ""}`;
    });
  }

  async function gerarCardapios() {
    if (!matrizId) {
      setErro("Nenhuma matriz com finalidade confirmada. Confirme a finalidade da matriz primeiro.");
      return;
    }
    await executar("cardapios", async () => {
      const { inicio, fim } = periodoDoMes(mes);
      const resposta = await abFetch<{ criados: number; pulados: number; ignoradas: string[] }>(auth, `/cardapios/matrizes/${matrizId}/gerar-periodo`, {
        method: "POST",
        body: JSON.stringify({ dataInicio: inicio, dataFim: fim, sobrescrever: false }),
      });
      return `Cardápios do mês: ${resposta.criados} criado(s), ${resposta.pulados} dia(s) pulado(s) por já existir ou faltar ficha.`;
    });
  }

  async function carregarCompras() {
    await executar("compras", async () => {
      const resposta = await abFetch<Compras>(auth, `/planejamento/compras-mensal?mes=${encodeURIComponent(mes)}&estoqueSegurancaPercentual=10`);
      setCompras(resposta);
      return `Compras calculadas para ${resposta.diasComCardapio} dia(s) com cardápio e previsão.`;
    });
  }

  const totalPessoas = Math.round(numero(adultos) + numero(criancas));

  return (
    <AbPage
      titulo="Planejamento mensal"
      descricao="Informe os hóspedes previstos do mês; o sistema distribui por dia, gera briefings, repete o cardápio semanal e calcula compras descontando estoque e pedidos em aberto."
      erro={erro}
      aviso={aviso}
      acoes={<Link href="/hotelaria/restaurante/demanda" className={botaoClass}>Ver demanda</Link>}
    >
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { rotulo: "Mês", valor: mes, icone: CalendarRange },
          { rotulo: "Hóspedes previstos", valor: totalPessoas ? String(totalPessoas) : "—", icone: Users },
          { rotulo: "Matrizes confirmadas", valor: String(matrizes.length), icone: ClipboardList },
          { rotulo: "Compras do mês", valor: compras ? compras.porInsumo.length + " insumo(s)" : "—", icone: Package },
        ].map((item) => {
          const Icone = item.icone;
          return (
            <div key={item.rotulo} className="rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between text-sm text-muted-foreground"><span>{item.rotulo}</span><Icone className="h-5 w-5 text-primary" /></div>
              <p className="mt-2 text-2xl font-semibold tabular-nums">{item.valor}</p>
            </div>
          );
        })}
      </section>

      <Card titulo="1. Previsão de hóspedes do mês" descricao="O total é distribuído por dia com peso maior em sexta/sábado/domingo. A previsão não sobrescreve a presença real já lançada.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <Campo label="Mês"><input type="month" className={inputClass} value={mes} onChange={(e) => { setMes(e.target.value || mesAtual()); setCompras(null); }} /></Campo>
          <Campo label="Adultos no mês"><input type="number" min={0} className={inputClass} value={adultos} onChange={(e) => setAdultos(e.target.value)} placeholder="0" /></Campo>
          <Campo label="Crianças no mês"><input type="number" min={0} className={inputClass} value={criancas} onChange={(e) => setCriancas(e.target.value)} placeholder="0" /></Campo>
          <Campo label="UH no mês (opcional)"><input type="number" min={0} className={inputClass} value={uh} onChange={(e) => setUh(e.target.value)} placeholder="—" /></Campo>
          <Campo label="Fator fim de semana"><input type="number" min={1} max={3} step="0.05" className={inputClass} value={fator} onChange={(e) => setFator(e.target.value)} /></Campo>
          <div className="flex items-end">
            <button type="button" className={botaoPrimarioClass} disabled={ocupado !== null} onClick={() => void salvarPrevisao()}>
              {ocupado === "previsao" ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : null} Salvar previsão
            </button>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card titulo="2. Briefings do mês" descricao="Gera a previsão de cada serviço a partir da ocupação/previsão e dos parâmetros de adesão. Não sobrescreve briefing existente.">
          <button type="button" className={botaoPrimarioClass} disabled={ocupado !== null} onClick={() => void gerarBriefings()}>
            {ocupado === "briefings" ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : null} Gerar briefings do mês
          </button>
          <p className="mt-2 text-xs text-muted-foreground">Serviços sem adesão parametrizada ficam pendentes e não geram número.</p>
        </Card>
        <Card titulo="3. Cardápio semanal repetido" descricao="O cardápio é semanal: gera uma ocorrência por dia do mês, repetindo o dia da semana da matriz. Dias já existentes são preservados.">
          <div className="flex flex-wrap items-end gap-2">
            <Campo label="Matriz">
              <select className={inputClass} value={matrizId} onChange={(e) => setMatrizId(e.target.value)}>
                {matrizes.length === 0 ? <option value="">Nenhuma matriz confirmada</option> : matrizes.map((matriz) => (
                  <option key={matriz.id} value={matriz.id}>{matriz.nome} · {SERVICOS[matriz.servico] ?? matriz.servico} · {matriz.resumo.vinculados}/{matriz.resumo.itens} fichas</option>
                ))}
              </select>
            </Campo>
            <button type="button" className={botaoPrimarioClass} disabled={ocupado !== null} onClick={() => void gerarCardapios()}>
              {ocupado === "cardapios" ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : null} Gerar cardápios do mês
            </button>
          </div>
          {matrizes.length === 0 ? <p className="mt-2 text-xs text-amber-700">Confirme a finalidade da matriz em “Matriz semanal importada”.</p> : null}
        </Card>
      </div>

      <Card
        titulo="4. Compras do mês"
        descricao="Necessidade = receita × hóspedes. Compra = necessidade + segurança − estoque − pedidos em aberto; embalagem arredonda para cima."
        acoes={<button type="button" className={botaoClass} disabled={ocupado !== null} onClick={() => void carregarCompras()}>{ocupado === "compras" ? "Calculando…" : <><RefreshCw className="mr-1 inline h-4 w-4" />Calcular compras</>}</button>}
      >
        {compras ? (
          <>
            <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["Necessário", compras.totais.necessario],
                ["Comprar", compras.totais.comprar],
                ["Insumos", compras.itens],
                ["Sem catálogo", compras.totais.semCatalogo],
              ].map(([rotulo, valor]) => (
                <div key={String(rotulo)} className="rounded-lg border bg-muted/20 p-3">
                  <p className="text-xs text-muted-foreground">{rotulo}</p>
                  <p className="text-xl font-semibold tabular-nums">{Number(valor).toLocaleString("pt-BR")}</p>
                </div>
              ))}
            </div>
            {compras.avisos.length > 0 ? <ul className="mb-3 list-disc rounded border border-amber-200 bg-amber-50 p-3 pl-8 text-sm text-amber-900">{compras.avisos.map((item) => <li key={item}>{item}</li>)}</ul> : null}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr><th className="p-2">Insumo</th><th className="p-2">Un.</th><th className="p-2">Necessário</th><th className="p-2">Estoque</th><th className="p-2">Em pedido</th><th className="p-2">Segurança</th><th className="p-2">Comprar</th><th className="p-2">Média/dia</th><th className="p-2">Semanas</th></tr>
                </thead>
                <tbody>
                  {compras.porInsumo.length === 0 ? <TabelaVazia colunas={9} mensagem="Sem cardápio + previsão no mês. Gere briefings e cardápios primeiro." /> : compras.porInsumo.map((item) => (
                    <tr key={`${item.insumoId ?? item.insumoNome}|${item.unidade}`} className="border-t align-top">
                      <td className="p-2 font-medium">{item.insumoNome}{item.catalogoPendente ? <span className="ml-1 text-xs text-amber-700">(sem catálogo)</span> : null}</td>
                      <td className="p-2">{item.unidade}</td>
                      <td className="p-2 tabular-nums">{item.necessario.toLocaleString("pt-BR")}</td>
                      <td className="p-2 tabular-nums">{item.estoque.toLocaleString("pt-BR")}</td>
                      <td className="p-2 tabular-nums">{item.pedidosEmAberto.toLocaleString("pt-BR")}</td>
                      <td className="p-2 tabular-nums">{item.estoqueSeguranca.toLocaleString("pt-BR")}</td>
                      <td className="p-2 font-semibold tabular-nums">{item.comprar.toLocaleString("pt-BR")}</td>
                      <td className="p-2 tabular-nums">{item.mediaDiaria.toLocaleString("pt-BR")}</td>
                      <td className="p-2 text-xs text-muted-foreground">{item.porSemana.map((semana) => `${semana.semana}: ${semana.quantidade.toLocaleString("pt-BR")}`).join(" · ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{compras.metodo}</p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Escolha o mês, gere briefings e cardápios e clique em “Calcular compras”.</p>
        )}
      </Card>
    </AbPage>
  );
}
