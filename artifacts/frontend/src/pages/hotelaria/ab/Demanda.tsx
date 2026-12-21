import { ReceitaAberta } from "./ReceitaAberta";
import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import {
  listarCardapios,
  salvarPrevisaoBriffing,
  type AbAuth,
  type Cardapio,
  type CardapioServico,
} from "@/lib/ab/client";
import { abFetch, formatarDataBR, formatarMoeda, formatarNumero, hojeISO, mensagemApi, somarDias } from "@/lib/ab/http";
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
  ocupacaoDoDia?: boolean; periodo: { inicio: string; fim: string };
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
  const [detalhe, setDetalhe] = useState<{ data: string; servico: string } | null>(null);
  const [detalheCardapio, setDetalheCardapio] = useState<Cardapio | null>(null);
  const [detalheCusto, setDetalheCusto] = useState<number | null>(null);
  const [detalheCarregando, setDetalheCarregando] = useState(false);
  const [pessoasAjuste, setPessoasAjuste] = useState<string>("");
  const [salvandoAjuste, setSalvandoAjuste] = useState(false);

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

  /** Abre o serviço do dia: cardápio, briefing, custo e ajuste de hóspedes. */
  async function abrirDetalhe(data: string, servico: string) {
    setDetalhe({ data, servico });
    setDetalheCarregando(true);
    setDetalheCardapio(null);
    setDetalheCusto(null);
    const dia = dados?.dias.find((item) => item.data === data);
    const item = dia?.servicos[servico];
    setPessoasAjuste(String(item?.previsao?.pessoas ?? item?.sugestaoPessoas ?? ""));
    try {
      const cardapios = await listarCardapios(auth, { data, servico: servico as CardapioServico });
      setDetalheCardapio(cardapios[0] ?? null);
    } catch {
      setDetalheCardapio(null);
    }
    try {
      const painel = await abFetch<{ custoIngredientes:number; itens:unknown[]; pendenciasIngredientes:string[] }>(auth, `/financeiro/projetado?dataInicio=${data}&dataFim=${data}&servico=${encodeURIComponent(servico)}`);
      setDetalheCusto(painel.itens.length && !painel.pendenciasIngredientes.length ? painel.custoIngredientes : null);
    } catch {
      setDetalheCusto(null);
    } finally {
      setDetalheCarregando(false);
    }
  }

  async function ajustarHospedes(sinal: 1 | -1 | 0) {
    if (!detalhe) return;
    const dia = dados?.dias.find((item) => item.data === detalhe.data);
    const item = dia?.servicos[detalhe.servico];
    const atual = item?.previsao?.pessoas ?? item?.sugestaoPessoas ?? 0;
    const alvo = sinal === 0 ? Number(pessoasAjuste) : atual + sinal;
    if (!Number.isFinite(alvo) || alvo < 0) { setErro("Informe um número de pessoas maior ou igual a zero."); return; }
    setSalvandoAjuste(true);
    setErro(null);
    try {
      await salvarPrevisaoBriffing(auth, {
        data: detalhe.data,
        servico: detalhe.servico as CardapioServico,
        ocupacao: Math.round(alvo),
        adultosEquivalentes: null,
      });
      await carregar();
      setAviso(`${ROTULOS[detalhe.servico] ?? detalhe.servico} de ${formatarDataBR(detalhe.data)} ajustado para ${Math.round(alvo)} pessoa(s).`);
      setDetalhe(null);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setSalvandoAjuste(false);
    }
  }

  const diaDetalhe = detalhe ? dados?.dias.find((dia) => dia.data === detalhe.data) ?? null : null;
  const itemDetalhe = detalhe ? diaDetalhe?.servicos[detalhe.servico] ?? null : null;
  const pessoasAtuais = itemDetalhe?.previsao?.pessoas ?? itemDetalhe?.sugestaoPessoas ?? null;

  return (
    <AbPage
      titulo="Previsão de demanda"
      descricao="Pessoas reais, adultos equivalentes e atendimentos por serviço. Adesão configurada é respeitada; serviço sem parâmetro usa 100% — a mesma regra do briefing automático."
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
          <button
            key={item.servico}
            type="button"
            onClick={() => {
              const primeiro = dados?.dias.find((dia) => dia.servicos[item.servico])?.data ?? dados?.dias[0]?.data;
              if (primeiro) void abrirDetalhe(primeiro, item.servico);
            }}
            className="rounded-xl border bg-card p-4 text-left hover:bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <p className="text-sm text-muted-foreground">{ROTULOS[item.servico] ?? item.servico}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{formatarNumero(item.pessoas)} pessoas</p>
            <p className="text-xs text-muted-foreground">{formatarNumero(item.equivalentes, 1)} adultos equivalentes · {item.diasConfirmados} confirmado(s) no período</p>
          </button>
        ))}
      </div>

      <Card titulo="Demanda por data e serviço" descricao={dados?.ocupacaoDoDia ? "Hóspedes da data selecionada. Equivalentes orientam as porções. Refeitório e eventos têm público próprio." : "Café, lanche da manhã e almoço usam a noite anterior."}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="p-2">Data</th>
                <th className="p-2">Hóspedes da noite</th>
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
                      <td key={servico} className="p-1 text-center">
                        <button
                          type="button"
                          onClick={() => void abrirDetalhe(dia.data, servico)}
                          className="w-full rounded-md px-2 py-1 text-center hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          title={`Abrir ${ROTULOS[servico] ?? servico} de ${formatarDataBR(dia.data)}`}
                        >
                          <span className="block font-medium tabular-nums">{item.previsao?.pessoas ?? item.sugestaoPessoas ?? "—"}</span>
                          <span className="block text-xs text-muted-foreground">
                            {item.origem === "confirmada" ? `confirmado${item.previsao?.equivalentes !== null && item.previsao?.equivalentes !== undefined ? ` · ${item.previsao.equivalentes.toFixed(1)} eq.` : ""}` : item.origem === "calculada" ? `sugestão · ${item.sugestaoEquivalentes?.toFixed(1) ?? "—"} eq.` : "sem dado"}
                          </span>
                          {item.previsao && item.sugestaoPessoas !== null && item.previsao.pessoas !== item.sugestaoPessoas ? <span className="block text-xs text-amber-700">Ocupação sugere {item.sugestaoPessoas}</span> : null}
                          {item.previsao && item.sugestaoPessoas === null ? <span className="block text-xs text-amber-700">Sem base de ocupação</span> : null}
                        </button>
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

      <Card titulo="Confirmar previsões" descricao="Confirme o período para preparar briefings e compras. Sem marcar ‘sobrescrever’, datas já preenchidas são preservadas.">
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

      {detalhe ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`${ROTULOS[detalhe.servico] ?? detalhe.servico} de ${formatarDataBR(detalhe.data)}`}
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border bg-card p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Serviço do dia</p>
                <h2 className="text-lg font-semibold">{ROTULOS[detalhe.servico] ?? detalhe.servico} · {formatarDataBR(detalhe.data)}</h2>
              </div>
              <button type="button" className={botaoClass} onClick={() => setDetalhe(null)}>Fechar</button>
            </div>

            {detalheCarregando ? (
              <p className="mt-4 text-sm text-muted-foreground">Carregando cardápio e custo…</p>
            ) : (
              <div className="mt-4 space-y-4 text-sm">
                <div className="grid gap-2 sm:grid-cols-3">
                  <div className="rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">Ocupação do dia</p>
                    <p className="font-semibold tabular-nums">
                      {diaDetalhe?.ocupacao ? `${formatarNumero(diaDetalhe.ocupacao.adultos)} adultos + ${formatarNumero(diaDetalhe.ocupacao.criancas)} crianças` : "Sem ocupação"}
                    </p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">Pessoas no serviço</p>
                    <p className="font-semibold tabular-nums">{pessoasAtuais ?? "—"}</p>
                    <p className="text-xs text-muted-foreground">
                      {itemDetalhe?.origem === "confirmada" ? "previsão confirmada" : itemDetalhe?.origem === "calculada" ? "sugestão calculada" : "sem dado"}
                    </p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">Adultos equivalentes</p>
                    <p className="font-semibold tabular-nums">
                      {itemDetalhe?.previsao?.equivalentes !== null && itemDetalhe?.previsao?.equivalentes !== undefined
                        ? itemDetalhe.previsao.equivalentes.toFixed(1)
                        : itemDetalhe?.sugestaoEquivalentes?.toFixed(1) ?? "—"}
                    </p>
                  </div>
                </div>

                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Cardápio do dia</p>
                  {detalheCardapio ? (
                    <>
                      <p className="font-semibold">{detalheCardapio.nome}</p>
                      {detalheCardapio.itens.length === 0 ? (
                        <p className="mt-1 text-xs text-muted-foreground">Cardápio sem prato vinculado.</p>
                      ) : (
                        <ul className="mt-1 flex flex-wrap gap-1">
                          {detalheCardapio.itens.map((prato) => (
                            <li key={prato.id}><ReceitaAberta key={auth.tenantId+prato.fichaId} auth={auth} id={prato.fichaId} nome={prato.fichaNome}/></li>
                          ))}
                        </ul>
                      )}
                    </>
                  ) : (
                    <p className="mt-1 text-xs text-muted-foreground">Nenhum cardápio cadastrado para este serviço nesta data.</p>
                  )}
                </div>

                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Briefing</p>
                  {itemDetalhe?.previsao ? (
                    <p className="mt-1">
                      Confirmado com <strong>{itemDetalhe.previsao.pessoas}</strong> pessoa(s)
                      {itemDetalhe.previsao.equivalentes !== null ? ` · ${itemDetalhe.previsao.equivalentes.toFixed(1)} equivalentes` : ""}.
                    </p>
                  ) : (
                    <p className="mt-1">Ainda não confirmado: a sugestão é {itemDetalhe?.sugestaoPessoas ?? "—"} pessoa(s). Confirme para gerar o briefing.</p>
                  )}
                </div>

                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Custo estimado do serviço</p>
                  {detalheCusto !== null && pessoasAtuais !== null ? (
                    <p className="mt-1 font-semibold tabular-nums">{formatarMoeda(detalheCusto)}</p>
                  ) : (
                    <p className="mt-1 text-xs text-muted-foreground">Custo por refeição não apurado — depende de ficha e avaliação de estoque.</p>
                  )}
                </div>

                <a className={botaoPrimarioClass} href={`/hotelaria/restaurante/briffing/imprimir?data=${detalhe.data}&sel=${detalhe.data}:${detalhe.servico}`}>Imprimir briefing do serviço</a>
                {dados?.ocupacaoDoDia && !["evento","outro"].includes(detalhe.servico) ? <a className={botaoClass} href="/hotelaria/restaurante/ocupacao">Alterar ocupação ou colaboradores</a> : <div className="rounded-lg border border-dashed p-3">
                  <p className="font-medium">Adicionar ou subtrair hóspedes</p>
                  <p className="text-xs text-muted-foreground">Grava a previsão confirmada deste serviço nesta data.</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button type="button" className={botaoClass} disabled={salvandoAjuste} onClick={() => void ajustarHospedes(-1)}>−1</button>
                    <input
                      type="number"
                      min={0}
                      className={`${inputClass} w-24`}
                      value={pessoasAjuste}
                      onChange={(event) => setPessoasAjuste(event.target.value)}
                    />
                    <button type="button" className={botaoClass} disabled={salvandoAjuste} onClick={() => void ajustarHospedes(1)}>+1</button>
                    <button type="button" className={botaoPrimarioClass} disabled={salvandoAjuste} onClick={() => void ajustarHospedes(0)}>Salvar pessoas</button>
                  </div>
                </div>}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </AbPage>
  );
}
