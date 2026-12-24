import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, formatarDataBR, formatarMoeda, formatarNumero, hojeISO, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, botaoPrimarioClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

type Cmv = {
  periodo: { inicio: string; fim: string };
  cmv: { cmv: number; cmvPercentual: number | null; formula: string; pendencias: string[] };
  composicao: {
    estoqueInicial: { valor: number; estimado: boolean; data: string | null };
    estoqueFinal: { valor: number; estimado: boolean; data: string | null };
    compras: { valor: number; recebimentos: number; semCusto: number };
    ajustes: { valor: number; itens: number };
    desperdicio: { kg: number; custo: number; semCusto: number; percentualSobreCmv: number | null };
  };
  receita: { valor: number | null; pessoasDia: number; metodo: string };
  resultado: {
    cmvAlimentos: number; cmvBebidas: number; cmvTotal: number; margemContribuicao: number;
    margemContribuicaoPercentual: number | null; despesasOperacionais: number; resultadoOperacional: number;
    margemOperacionalPercentual: number | null; custoMaoDeObra: number;
  };
  refeicoes: number;
  custoPorRefeicao: number | null;
  custoPorHospedeDia: number | null;
  pendencias: string[];
};

type Despesa = { id: string; data: string; categoria: string; descricao: string | null; valor: string };

type Projetado = { custoIngredientes: number; cmvProjetado: number; itens: Array<{ prato: string; data: string; servico: string; porcoes: number; custoPorPorcao: number; custoTotal: number }>; pendencias: string[] };

const CATEGORIAS = [
  ["alimentos", "Alimentos"],
  ["bebidas", "Bebidas"],
  ["mao_de_obra_fixa", "Mão de obra fixa"],
  ["extras", "Extras"],
  ["energia", "Energia"],
  ["gas", "Gás"],
  ["agua", "Água"],
  ["limpeza", "Limpeza"],
  ["manutencao", "Manutenção"],
  ["outros", "Outros"],
] as const;

export default function Financeiro({ aba }: { aba: "cmv" | "custos" | "lucratividade" }) {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);
  const [inicio, setInicio] = useState(`${hojeISO().slice(0, 7)}-01`);
  const [fim, setFim] = useState(hojeISO());
  const [cmv, setCmv] = useState<Cmv | null>(null);
  const [projetado, setProjetado] = useState<Projetado | null>(null);
  const [despesas, setDespesas] = useState<Despesa[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [nova, setNova] = useState({ data: hojeISO(), categoria: "mao_de_obra_fixa", descricao: "", valor: "" });

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      const [c, p, d] = await Promise.all([
        abFetch<Cmv>(auth, `/financeiro/cmv?dataInicio=${inicio}&dataFim=${fim}`),
        abFetch<Projetado>(auth, `/financeiro/projetado?dataInicio=${inicio}&dataFim=${fim}`),
        abFetch<{ despesas: Despesa[] }>(auth, `/financeiro/despesas?dataInicio=${inicio}&dataFim=${fim}`),
      ]);
      setCmv(c);
      setProjetado(p);
      setDespesas(d.despesas);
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

  async function adicionarDespesa() {
    setErro(null);
    setAviso(null);
    try {
      await abFetch(auth, "/financeiro/despesas", {
        method: "POST",
        body: JSON.stringify({ data: nova.data, categoria: nova.categoria, descricao: nova.descricao || null, valor: Number(nova.valor) }),
      });
      setAviso("Despesa registrada. Ela entra no resultado operacional, não no CMV de alimentos.");
      setNova({ data: hojeISO(), categoria: "mao_de_obra_fixa", descricao: "", valor: "" });
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  const titulo = aba === "cmv" ? "CMV real, projetado e meta" : aba === "custos" ? "Custos operacionais" : "Lucratividade do restaurante";
  const descricao = aba === "cmv"
    ? "CMV = estoque inicial + compras líquidas − estoque final + ajustes. A transferência interna não entra; a receita vem da parcela da diária por pensionamento."
    : aba === "custos"
      ? "Despesas operacionais separadas do CMV: mão de obra, energia, gás, água, limpeza, manutenção e outros."
      : "Resultado = receita atribuível − CMV − despesas operacionais. Sem receita válida, os percentuais ficam “não apurado”.";

  return (
    <AbPage
      titulo={titulo}
      descricao={descricao}
      erro={erro}
      aviso={aviso}
      carregando={carregando && !cmv}
      acoes={<><Link href="/hotelaria/restaurante/estoque" className={botaoClass}>Avaliar estoque</Link><Link href="/hotelaria/restaurante/configuracoes" className={botaoClass}>Metas</Link></>}
    >
      <Card titulo="Período" descricao="O CMV real depende de avaliação de estoque nas datas. Sem snapshot, o valor atual é usado como estimativa e a tela avisa.">
        <div className="flex flex-wrap items-end gap-3">
          <Campo label="Início"><input type="date" className={inputClass} value={inicio} onChange={(event) => setInicio(event.target.value || inicio)} /></Campo>
          <Campo label="Fim"><input type="date" className={inputClass} value={fim} onChange={(event) => setFim(event.target.value || fim)} /></Campo>
          <button type="button" className={botaoClass} onClick={() => void carregar()} disabled={carregando}>Consultar</button>
        </div>
      </Card>
      {projetado && <Card titulo="Custo previsto por serviço" descricao="Soma das receitas e dos itens comprados no período selecionado.">
        {projetado.pendencias.length>0 && <p className="text-amber-700">Projeção parcial. Confira os itens sem preço ou ficha.</p>}
        {Array.from(new Set(projetado.itens.map(i=>i.servico))).sort().map(servico=>{
          const itens=projetado.itens.filter(i=>i.servico===servico);
          const total=itens.reduce((v,i)=>v+i.custoTotal,0);
          return <details key={servico} className="border-b py-2 text-sm"><summary className="cursor-pointer font-medium">
            {({cafe_manha:"Café da manhã",lanche_manha:"Lanche da manhã",almoco:"Almoço",lanche_tarde:"Lanche da tarde",jantar:"Jantar",refeitorio:"Refeitório",evento:"Eventos"} as Record<string,string>)[servico]??servico} · {formatarMoeda(total)}
          </summary>{itens.map((i,k)=><p key={k}>{formatarDataBR(i.data)} · {i.prato} · {formatarMoeda(i.custoTotal)}</p>)}</details>;
        })}
        {!projetado.itens.length && <p>Sem itens calculados para este período.</p>}
      </Card>}

      {cmv && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">CMV do período</p><p className="mt-2 text-2xl font-semibold">{formatarMoeda(cmv.cmv.cmv)}</p><p className="text-xs text-muted-foreground">{cmv.cmv.formula}</p></div>
          <div className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">CMV %</p><p className="mt-2 text-2xl font-semibold">{cmv.cmv.cmvPercentual === null ? "Não apurado" : `${cmv.cmv.cmvPercentual}%`}</p><p className="text-xs text-muted-foreground">{cmv.receita.valor === null ? "Sem receita atribuível" : `${cmv.receita.pessoasDia} pessoas-dia`}</p></div>
          <div className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">Custo por refeição</p><p className="mt-2 text-2xl font-semibold">{formatarMoeda(cmv.custoPorRefeicao)}</p><p className="text-xs text-muted-foreground">{formatarNumero(cmv.refeicoes)} atendimentos no período</p></div>
          <div className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">Custo por hóspede-dia</p><p className="mt-2 text-2xl font-semibold">{formatarMoeda(cmv.custoPorHospedeDia)}</p><p className="text-xs text-muted-foreground">Denominador: pessoas-dia com ocupação</p></div>
        </div>
      )}

      {cmv && aba === "cmv" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card titulo="Composição do CMV" descricao="Cada linha vem de uma tabela; o detalhamento até o movimento é possível na API.">
            <table className="w-full text-sm">
              <tbody>
                {[
                  ["Estoque inicial", cmv.composicao.estoqueInicial.valor, cmv.composicao.estoqueInicial.estimado ? "estimado • " + (cmv.composicao.estoqueInicial.data ?? "saldo atual") : cmv.composicao.estoqueInicial.data ?? ""],
                  ["Compras líquidas", cmv.composicao.compras.valor, `${cmv.composicao.compras.recebimentos} recebimento(s)`],
                  ["Estoque final", -cmv.composicao.estoqueFinal.valor, cmv.composicao.estoqueFinal.estimado ? "estimado • " + (cmv.composicao.estoqueFinal.data ?? "saldo atual") : cmv.composicao.estoqueFinal.data ?? ""],
                  ["Ajustes de inventário", cmv.composicao.ajustes.valor, `${cmv.composicao.ajustes.itens} item(ns)`],
                ].map(([rotulo, valor, detalhe]) => (
                  <tr key={String(rotulo)} className="border-t">
                    <td className="p-2">{rotulo}<span className="block text-xs text-muted-foreground">{detalhe}</span></td>
                    <td className="p-2 text-right tabular-nums">{formatarMoeda(Number(valor))}</td>
                  </tr>
                ))}
                <tr className="border-t font-semibold"><td className="p-2">CMV</td><td className="p-2 text-right tabular-nums">{formatarMoeda(cmv.cmv.cmv)}</td></tr>
              </tbody>
            </table>
          </Card>
          <Card titulo="Desperdício e CMV projetado" descricao="O custo da sobra é indicador: já está no CMV pelo consumo do insumo, não é somado de novo.">
            <p className="text-sm">Desperdício: <strong>{formatarNumero(cmv.composicao.desperdicio.kg, 3)} kg</strong> · {formatarMoeda(cmv.composicao.desperdicio.custo)}</p>
            <p className="text-sm text-muted-foreground">{cmv.composicao.desperdicio.percentualSobreCmv === null ? "Percentual sobre o CMV não apurado" : `${cmv.composicao.desperdicio.percentualSobreCmv}% do CMV`}</p>
            <div className="mt-3 rounded-lg border p-3 text-sm">
              <p>CMV projetado pelo cardápio: <strong>{formatarMoeda(projetado?.cmvProjetado ?? null)}</strong></p>
              <p className="text-xs text-muted-foreground">{projetado?.itens.length ?? 0} prato(s) com ficha e cardápio no período.</p>
            </div>
          </Card>
        </div>
      )}

      {cmv && aba !== "custos" && (
        <Card titulo="Receita atribuída e margem" descricao={cmv.receita.metodo}>
          {(cmv.composicao.estoqueInicial.estimado || cmv.composicao.estoqueFinal.estimado) &&
            <p role="status" className="text-sm font-semibold text-amber-700">Resultado provisório. Confira o estoque nas duas datas de corte antes do fechamento.</p>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
            <div><p className="text-muted-foreground">Receita atribuível</p><p className="text-lg font-semibold">{formatarMoeda(cmv.receita.valor)}</p></div>
            <div><p className="text-muted-foreground">Margem de contribuição</p><p className="text-lg font-semibold">{cmv.resultado.margemOperacionalPercentual == null ? "Não apurado" : formatarMoeda(cmv.resultado.margemContribuicao)}</p><p className="text-xs text-muted-foreground">{cmv.resultado.margemContribuicaoPercentual === null ? "Não apurada" : `${cmv.resultado.margemContribuicaoPercentual}%`}</p></div>
            <div><p className="text-muted-foreground">Despesas operacionais</p><p className="text-lg font-semibold">{formatarMoeda(cmv.resultado.despesasOperacionais)}</p><p className="text-xs text-muted-foreground">Mão de obra: {formatarMoeda(cmv.resultado.custoMaoDeObra)}</p></div>
            <div><p className="text-muted-foreground">Resultado operacional</p><p className="text-lg font-semibold">{cmv.resultado.margemOperacionalPercentual == null ? "Não apurado" : formatarMoeda(cmv.resultado.resultadoOperacional)}</p><p className="text-xs text-muted-foreground">{cmv.resultado.margemOperacionalPercentual === null ? "Não apurada" : `${cmv.resultado.margemOperacionalPercentual}%`}</p></div>
          </div>
        </Card>
      )}

      {aba === "custos" && (
        <>
          <Card titulo="Nova despesa" descricao="O resultado usa o CMV de estoque. Lançamentos de alimentos e bebidas servem para conferência, sem nova dedução.">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Campo label="Data"><input type="date" className={inputClass} value={nova.data} onChange={(event) => setNova({ ...nova, data: event.target.value })} /></Campo>
              <Campo label="Categoria">
                <select className={inputClass} value={nova.categoria} onChange={(event) => setNova({ ...nova, categoria: event.target.value })}>
                  {CATEGORIAS.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
                </select>
              </Campo>
              <Campo label="Descrição"><input className={inputClass} value={nova.descricao} onChange={(event) => setNova({ ...nova, descricao: event.target.value })} /></Campo>
              <Campo label="Valor (R$)"><input type="number" min={0} step="0.01" className={inputClass} value={nova.valor} onChange={(event) => setNova({ ...nova, valor: event.target.value })} /></Campo>
              <div className="flex items-end"><button type="button" className={botaoPrimarioClass} onClick={() => void adicionarDespesa()} disabled={!nova.valor}>Registrar</button></div>
            </div>
          </Card>
          <Card titulo="Despesas do período" descricao="Origem manual; integrações financeiras podem alimentar a mesma tabela.">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-muted-foreground"><tr><th className="p-2">Data</th><th className="p-2">Categoria</th><th className="p-2">Descrição</th><th className="p-2">Valor</th></tr></thead>
                <tbody>
                  {despesas.map((item) => <tr key={item.id} className="border-t"><td className="p-2">{formatarDataBR(item.data)}</td><td className="p-2">{item.categoria}</td><td className="p-2">{item.descricao ?? "—"}</td><td className="p-2 tabular-nums">{formatarMoeda(Number(item.valor))}</td></tr>)}
                  {despesas.length === 0 && <TabelaVazia colunas={4} mensagem="Nenhuma despesa no período." />}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {cmv && aba === "lucratividade" && (
        <Card titulo="Ranking de custo por prato" descricao="Custo projetado por prato no período (projeção, não realizado).">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr><th className="p-2">Prato</th><th className="p-2">Data</th><th className="p-2">Porções</th><th className="p-2">Custo/porção</th><th className="p-2">Custo total</th></tr></thead>
              <tbody>
                {(projetado?.itens ?? []).slice(0, 20).map((item, indice) => (
                  <tr key={`${item.prato}-${indice}`} className="border-t">
                    <td className="p-2 font-medium">{item.prato}</td><td className="p-2">{formatarDataBR(item.data)}</td>
                    <td className="p-2 tabular-nums">{formatarNumero(item.porcoes, 1)}</td>
                    <td className="p-2 tabular-nums">{formatarMoeda(item.custoPorPorcao)}</td>
                    <td className="p-2 tabular-nums">{formatarMoeda(item.custoTotal)}</td>
                  </tr>
                ))}
                {(projetado?.itens ?? []).length === 0 && <TabelaVazia colunas={5} mensagem="Sem cardápio com ficha no período." />}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {cmv && cmv.pendencias.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          <p className="font-semibold">Ressalvas do cálculo</p>
          <ul className="mt-1 list-disc pl-5">{cmv.pendencias.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      )}
    </AbPage>
  );
}

