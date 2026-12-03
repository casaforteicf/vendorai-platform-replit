import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, formatarDataBR, formatarMoeda, formatarNumero, hojeISO, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, botaoPrimarioClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

type Extra = {
  id: string; nome: string; funcao: string; telefone: string | null; whatsapp: string | null; ativo: boolean;
  valorDiaUtil: string | null; valorSabado: string | null; valorDomingo: string | null; valorFeriado: string | null; baseValor: string;
};
type Produtividade = { id: string; funcao: string; refeicoesPorHora: string; horasTurno: string; custoHora: string | null };
type Dimensionamento = {
  disponivel: boolean; motivo?: string; refeicoes: number;
  porFuncao?: Array<{ funcao: string; horasNecessarias: number; profissionaisNecessarios: number; profissionaisDisponiveis: number; deficit: number; horasPlanejadas: number; custoPrevisto: number | null }>;
  profissionaisNecessarios?: number; profissionaisDisponiveis?: number; deficitTotal?: number; horasPlanejadas?: number; custoPrevisto?: number | null; pendencias?: string[];
};

const SERVICOS = [["cafe_manha", "Café da manhã"], ["almoco", "Almoço"], ["jantar", "Jantar"], ["refeitorio", "Refeitório"]] as const;

export default function Escalas() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [tenantId, token]);
  const [extras, setExtras] = useState<Extra[]>([]);
  const [produtividade, setProdutividade] = useState<Produtividade[]>([]);
  const [dimensionamento, setDimensionamento] = useState<Dimensionamento | null>(null);
  const [data, setData] = useState(hojeISO());
  const [servico, setServico] = useState("almoco");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [convocando, setConvocando] = useState<string | null>(null);
  const [novoExtra, setNovoExtra] = useState({ nome: "", funcao: "", telefone: "", valorDiaUtil: "", valorSabado: "", valorDomingo: "", valorFeriado: "" });
  const [novaFuncao, setNovaFuncao] = useState({ funcao: "", refeicoesPorHora: "", horasTurno: "8", custoHora: "" });

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      const [ex, pr, di] = await Promise.all([
        abFetch<{ extras: Extra[] }>(auth, "/extras"),
        abFetch<{ funcoes: Produtividade[] }>(auth, "/produtividade"),
        abFetch<Dimensionamento>(auth, `/equipe/dimensionamento?data=${data}&servico=${servico}`),
      ]);
      setExtras(ex.extras);
      setProdutividade(pr.funcoes);
      setDimensionamento(di);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId, data, servico]);

  async function cadastrarExtra() {
    setErro(null);
    setAviso(null);
    try {
      await abFetch(auth, "/extras", {
        method: "POST",
        body: JSON.stringify({
          nome: novoExtra.nome,
          funcao: novoExtra.funcao,
          telefone: novoExtra.telefone || null,
          valorDiaUtil: novoExtra.valorDiaUtil ? Number(novoExtra.valorDiaUtil) : null,
          valorSabado: novoExtra.valorSabado ? Number(novoExtra.valorSabado) : null,
          valorDomingo: novoExtra.valorDomingo ? Number(novoExtra.valorDomingo) : null,
          valorFeriado: novoExtra.valorFeriado ? Number(novoExtra.valorFeriado) : null,
        }),
      });
      setAviso("Extra cadastrado. Convocações usam o valor do tipo de dia e dependem de autorização.");
      setNovoExtra({ nome: "", funcao: "", telefone: "", valorDiaUtil: "", valorSabado: "", valorDomingo: "", valorFeriado: "" });
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function salvarProdutividade() {
    setErro(null);
    setAviso(null);
    try {
      await abFetch(auth, "/produtividade", {
        method: "PUT",
        body: JSON.stringify({
          funcao: novaFuncao.funcao,
          refeicoesPorHora: Number(novaFuncao.refeicoesPorHora),
          horasTurno: Number(novaFuncao.horasTurno),
          custoHora: novaFuncao.custoHora ? Number(novaFuncao.custoHora) : null,
        }),
      });
      setAviso("Produtividade da função salva. O dimensionamento passa a usar este índice.");
      setNovaFuncao({ funcao: "", refeicoesPorHora: "", horasTurno: "8", custoHora: "" });
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function convocar(extra: Extra) {
    // H08: bloqueia o controle enquanto a requisição está em andamento.
    if (convocando) return;
    setConvocando(extra.id);
    setErro(null);
    setAviso(null);
    try {
      const resultado = await abFetch<{ custo: number; criado?: boolean }>(auth, "/extras/convocacoes", {
        method: "POST",
        body: JSON.stringify({ extraId: extra.id, data, servico }),
      });
      const prefixo = resultado.criado === false
        ? `Convocação de ${extra.nome} já estava registrada`
        : `Convocação de ${extra.nome} registrada como prevista`;
      setAviso(`${prefixo}, custo ${formatarMoeda(resultado.custo)} (${data}). Registro interno: não envia convite ao colaborador.`);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setConvocando(null);
    }
  }

  return (
    <AbPage
      titulo="Escalas, extras e produtividade"
      descricao="Integra a escala existente (ab_equipe) com produtividade por função e cadastro de extras. Não cria cadastro paralelo de colaboradores."
      erro={erro}
      aviso={aviso}
      carregando={carregando && extras.length === 0 && produtividade.length === 0}
    >
      <Card titulo="Dimensionamento do serviço" descricao="Necessidade = refeições × complexidade ÷ produtividade da função ÷ jornada. Só funções parametrizadas entram no cálculo.">
        <div className="flex flex-wrap items-end gap-3">
          <Campo label="Data"><input type="date" className={inputClass} value={data} onChange={(event) => setData(event.target.value || hojeISO())} /></Campo>
          <Campo label="Serviço">
            <select className={inputClass} value={servico} onChange={(event) => setServico(event.target.value)}>
              {SERVICOS.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
            </select>
          </Campo>
          <button type="button" className={botaoClass} onClick={() => void carregar()}>Recalcular</button>
        </div>
        {dimensionamento && !dimensionamento.disponivel && <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">{dimensionamento.motivo}</p>}
        {dimensionamento?.disponivel && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr><th className="p-2">Função</th><th className="p-2">Horas necessárias</th><th className="p-2">Necessários</th><th className="p-2">Escalados</th><th className="p-2">Déficit</th><th className="p-2">Custo previsto</th></tr></thead>
              <tbody>
                {(dimensionamento.porFuncao ?? []).map((item) => (
                  <tr key={item.funcao} className={`border-t ${item.deficit > 0 ? "bg-amber-500/10" : ""}`}>
                    <td className="p-2 font-medium">{item.funcao}</td>
                    <td className="p-2 tabular-nums">{formatarNumero(item.horasNecessarias, 2)}</td>
                    <td className="p-2 tabular-nums">{item.profissionaisNecessarios}</td>
                    <td className="p-2 tabular-nums">{item.profissionaisDisponiveis}</td>
                    <td className="p-2 tabular-nums">{item.deficit}</td>
                    <td className="p-2 tabular-nums">{formatarMoeda(item.custoPrevisto)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-sm">Total: {dimensionamento.profissionaisNecessarios} necessários · {dimensionamento.profissionaisDisponiveis} escalados · déficit {dimensionamento.deficitTotal} · custo {formatarMoeda(dimensionamento.custoPrevisto)}.</p>
            {(dimensionamento.pendencias ?? []).map((item) => <p key={item} className="text-xs text-amber-700 dark:text-amber-300">{item}</p>)}
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card titulo="Produtividade por função" descricao="Um índice único para toda a equipe distorce o dimensionamento; cada função tem o seu.">
          <div className="grid gap-2 sm:grid-cols-4">
            <Campo label="Função" className="sm:col-span-2"><input className={inputClass} value={novaFuncao.funcao} onChange={(event) => setNovaFuncao({ ...novaFuncao, funcao: event.target.value })} /></Campo>
            <Campo label="Refeições/hora"><input type="number" min={0} step="0.1" className={inputClass} value={novaFuncao.refeicoesPorHora} onChange={(event) => setNovaFuncao({ ...novaFuncao, refeicoesPorHora: event.target.value })} /></Campo>
            <Campo label="Horas/turno"><input type="number" min={1} max={24} step="0.5" className={inputClass} value={novaFuncao.horasTurno} onChange={(event) => setNovaFuncao({ ...novaFuncao, horasTurno: event.target.value })} /></Campo>
            <Campo label="Custo/hora (R$)"><input type="number" min={0} step="0.01" className={inputClass} value={novaFuncao.custoHora} onChange={(event) => setNovaFuncao({ ...novaFuncao, custoHora: event.target.value })} /></Campo>
          </div>
          <button type="button" className={`${botaoPrimarioClass} mt-2`} onClick={() => void salvarProdutividade()} disabled={!novaFuncao.funcao || !novaFuncao.refeicoesPorHora}>Salvar função</button>
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="p-2">Função</th><th className="p-2">Refeições/h</th><th className="p-2">Horas</th><th className="p-2">Custo/h</th></tr></thead>
            <tbody>
              {produtividade.map((item) => <tr key={item.id} className="border-t"><td className="p-2">{item.funcao}</td><td className="p-2 tabular-nums">{item.refeicoesPorHora}</td><td className="p-2 tabular-nums">{item.horasTurno}</td><td className="p-2 tabular-nums">{item.custoHora === null ? "—" : formatarMoeda(Number(item.custoHora))}</td></tr>)}
              {produtividade.length === 0 && <TabelaVazia colunas={4} mensagem="Nenhuma função parametrizada." />}
            </tbody>
          </table>
        </Card>

        <Card titulo="Extras cadastrados" descricao="Valores diferentes por tipo de dia. A convocação é registrada como prevista (registro interno, não é contratação automática) e não envia convite ao colaborador.">
          <div className="grid gap-2 sm:grid-cols-3">
            <Campo label="Nome"><input className={inputClass} value={novoExtra.nome} onChange={(event) => setNovoExtra({ ...novoExtra, nome: event.target.value })} /></Campo>
            <Campo label="Função"><input className={inputClass} value={novoExtra.funcao} onChange={(event) => setNovoExtra({ ...novoExtra, funcao: event.target.value })} /></Campo>
            <Campo label="Telefone/WhatsApp"><input className={inputClass} value={novoExtra.telefone} onChange={(event) => setNovoExtra({ ...novoExtra, telefone: event.target.value })} /></Campo>
            <Campo label="Dia útil (R$)"><input type="number" min={0} className={inputClass} value={novoExtra.valorDiaUtil} onChange={(event) => setNovoExtra({ ...novoExtra, valorDiaUtil: event.target.value })} /></Campo>
            <Campo label="Sábado (R$)"><input type="number" min={0} className={inputClass} value={novoExtra.valorSabado} onChange={(event) => setNovoExtra({ ...novoExtra, valorSabado: event.target.value })} /></Campo>
            <Campo label="Domingo (R$)"><input type="number" min={0} className={inputClass} value={novoExtra.valorDomingo} onChange={(event) => setNovoExtra({ ...novoExtra, valorDomingo: event.target.value })} /></Campo>
            <Campo label="Feriado (R$)"><input type="number" min={0} className={inputClass} value={novoExtra.valorFeriado} onChange={(event) => setNovoExtra({ ...novoExtra, valorFeriado: event.target.value })} /></Campo>
          </div>
          <button type="button" className={`${botaoPrimarioClass} mt-2`} onClick={() => void cadastrarExtra()} disabled={!novoExtra.nome || !novoExtra.funcao}>Cadastrar extra</button>
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="p-2">Nome</th><th className="p-2">Função</th><th className="p-2">Contato</th><th className="p-2">Valores (útil/sáb/dom/fer)</th><th className="p-2">Ação</th></tr></thead>
            <tbody>
              {extras.map((item) => (
                <tr key={item.id} className="border-t">
                  <td className="p-2">{item.nome}</td><td className="p-2">{item.funcao}</td><td className="p-2">{item.telefone ?? item.whatsapp ?? "—"}</td>
                  <td className="p-2 text-xs">{[item.valorDiaUtil, item.valorSabado, item.valorDomingo, item.valorFeriado].map((valor) => valor === null ? "—" : formatarMoeda(Number(valor))).join(" / ")}</td>
                  <td className="p-2"><button type="button" disabled={convocando !== null} className={`${botaoClass} disabled:opacity-60`} onClick={() => void convocar(item)}>{convocando === item.id ? "Registrando…" : `Registrar convocação em ${formatarDataBR(data)}`}</button></td>
                </tr>
              ))}
              {extras.length === 0 && <TabelaVazia colunas={5} mensagem="Nenhum extra cadastrado." />}
            </tbody>
          </table>
        </Card>
      </div>
    </AbPage>
  );
}
