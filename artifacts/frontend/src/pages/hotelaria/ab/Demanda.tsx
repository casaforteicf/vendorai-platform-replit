import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, formatarDataBR, formatarNumero, hojeISO, mensagemApi, somarDias } from "@/lib/ab/http";
import { AbPage, botaoClass, botaoPrimarioClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

type Servico = {
  demanda: {
    pessoas: number;
    adultosEquivalentes: number;
    pessoasPrevistas: number | null;
    equivalentesPrevistos: number | null;
    pendencias: string[];
  } | null;
  sugestaoPessoas: number | null;
  sugestaoEquivalentes: number | null;
  previsao: { id: string; pessoas: number; equivalentes: number | null } | null;
  origem: "calculada" | "confirmada" | "sem_dados";
};

type Dia = {
  data: string;
  ocupacao: { adultos: number | null; criancas: number | null; uh: number | null; funcionarios: number | null; eventos: number | null } | null;
  servicos: Record<string, Servico>;
};

type Resposta = {
  periodo: { inicio: string; fim: string };
  dias: Dia[];
  resumo: Array<{ servico: string; pessoas: number; equivalentes: number; diasConfirmados: number; diasCalculados: number; diasSemDados: number }>;
  servicos: string[];
  pendencias: string[];
  metodo: string;
};

const ROTULOS: Record<string, string> = {
  cafe_manha: "Café da manhã",
  lanche_manha: "Lanche da manhã",
  almoco: "Almoço",
  lanche_tarde: "Lanche da tarde",
  jantar: "Jantar",
  refeitorio: "Refeitório",
  evento: "Eventos",
};

export default function Demanda() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);
  const [inicio, setInicio] = useState(hojeISO());
  const [fim, setFim] = useState(somarDias(hojeISO(), 6));
  const [dados, setDados] = useState<Resposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [sobrescrever, setSobrescrever] = useState(false);
  const [servicosSelecionados, setServicosSelecionados] = useState<string[]>(["cafe_manha", "almoco", "jantar"]);

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      setDados(await abFetch<Resposta>(auth, `/demanda?dataInicio=${inicio}&dataFim=${fim}`));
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

  async function confirmar() {
    setErro(null);
    setAviso(null);
    try {
      const resultado = await abFetch<{ gravadas: number; preservadas: number; semDados: string[] }>(auth, "/demanda/confirmar", {
        method: "POST",
        body: JSON.stringify({ dataInicio: inicio, dataFim: fim, servicos: servicosSelecionados, sobrescrever }),
      });
      setAviso(`${resultado.gravadas} previsão(ões) gravada(s); ${resultado.preservadas} preservada(s)${resultado.semDados.length ? `; ${resultado.semDados.length} dia(s) sem ocupação` : ""}.`);
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  const servicos = dados?.servicos.filter((servico) => servico !== "outro") ?? [];

  return (
    <AbPage
      titulo="Previsão de demanda"
      descricao="Pessoas reais, adultos equivalentes e atendimentos por serviço. A adesão só é aplicada quando o hotel configura; campo sem parâmetro não vira 100%."
      erro={erro}
      aviso={aviso}
      acoes={<Link href="/hotelaria/restaurante/configuracoes" className={botaoClass}>Configurar adesão e equivalência</Link>}
    >
      <Card titulo="Período" descricao="A ocupação precisa ter sido lançada/importada. Dia sem ocupação aparece como sem dado — não como zero.">
        <div className="flex flex-wrap items-end gap-3">
          <Campo label="Início"><input type="date" className={inputClass} value={inicio} onChange={(event) => setInicio(event.target.value || hojeISO())} /></Campo>
          <Campo label="Fim"><input type="date" className={inputClass} value={fim} onChange={(event) => setFim(event.target.value || somarDias(inicio, 6))} /></Campo>
          <button type="button" className={botaoClass} onClick={() => void carregar()} disabled={carregando}>Consultar</button>
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {(dados?.resumo ?? []).filter((item) => item.servico !== "outro").map((item) => (
          <div key={item.servico} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{ROTULOS[item.servico] ?? item.servico}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{formatarNumero(item.pessoas)} pessoas</p>
            <p className="text-xs text-muted-foreground">{formatarNumero(item.equivalentes, 1)} adultos equivalentes · {item.diasConfirmados} confirmado(s)</p>
          </div>
        ))}
      </div>

      <Card titulo="Demanda por data e serviço" descricao="Valor confirmado tem prioridade; a sugestão é apenas referência até revisão.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="p-2">Data</th>
                <th className="p-2">Ocupação</th>
                {servicos.map((servico) => <th key={servico} className="p-2 text-center">{ROTULOS[servico] ?? servico}</th>)}
              </tr>
            </thead>
            <tbody>
              {(dados?.dias ?? []).map((dia) => (
                <tr key={dia.data} className="border-t">
                  <td className="p-2 font-medium">{formatarDataBR(dia.data)}</td>
                  <td className="p-2 text-xs text-muted-foreground">
                    {dia.ocupacao ? `${formatarNumero(dia.ocupacao.adultos)} adultos + ${formatarNumero(dia.ocupacao.criancas)} crianças` : "Sem ocupação"}
                  </td>
                  {servicos.map((servico) => {
                    const item = dia.servicos[servico];
                    if (!item) return <td key={servico} className="p-2 text-center">—</td>;
                    return (
                      <td key={servico} className="p-2 text-center">
                        <span className="block font-medium tabular-nums">{item.previsao?.pessoas ?? item.sugestaoPessoas ?? "—"}</span>
                        <span className="block text-xs text-muted-foreground">
                          {item.origem === "confirmada" ? `confirmado${item.previsao?.equivalentes !== null && item.previsao?.equivalentes !== undefined ? ` · ${item.previsao.equivalentes.toFixed(1)} eq.` : ""}` : item.origem === "calculada" ? `sugestão · ${item.sugestaoEquivalentes?.toFixed(1) ?? "—"} eq.` : "sem dado"}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
              {(!dados || dados.dias.length === 0) && <TabelaVazia colunas={2 + servicos.length} mensagem="Nenhum dia no período consultado." />}
            </tbody>
          </table>
        </div>
      </Card>

      <Card titulo="Confirmar previsões" descricao="A confirmação grava a demanda revisada em ab_briffing_previsoes. Sem marcar ‘sobrescrever’, datas já preenchidas são preservadas.">
        <div className="flex flex-wrap items-center gap-3">
          {servicos.map((servico) => (
            <label key={servico} className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <input
                type="checkbox"
                checked={servicosSelecionados.includes(servico)}
                onChange={(event) => setServicosSelecionados((atual) => event.target.checked ? [...atual, servico] : atual.filter((item) => item !== servico))}
              />
              {ROTULOS[servico] ?? servico}
            </label>
          ))}
        </div>
        <label className="mt-3 inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={sobrescrever} onChange={(event) => setSobrescrever(event.target.checked)} />
          Sobrescrever previsões já existentes (operação explícita e auditada)
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={botaoPrimarioClass} onClick={() => void confirmar()} disabled={carregando || servicosSelecionados.length === 0}>Confirmar demanda do período</button>
          <Link href="/hotelaria/restaurante/ocupacao" className={botaoClass}>Lançar/importar ocupação</Link>
        </div>
        {dados && dados.pendencias.length > 0 && (
          <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
            <p className="font-medium">Pendências de cálculo</p>
            <ul className="mt-1 list-disc pl-5">{dados.pendencias.slice(0, 8).map((item) => <li key={item}>{item}</li>)}</ul>
          </div>
        )}
        {dados && <p className="mt-3 text-xs text-muted-foreground">{dados.metodo}</p>}
      </Card>
    </AbPage>
  );
}
