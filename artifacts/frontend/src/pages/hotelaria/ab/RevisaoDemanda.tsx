import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

/**
 * Revisão da demanda pelas sobras.
 *
 * O sistema NÃO altera a produção sozinho: mostra o desperdício por serviço,
 * compara com a meta e sugere um ajuste percentual com evidência. A aplicação
 * é decisão do gestor (parâmetros/produção).
 */

type Servico = {
  servico: string;
  rotulo: string;
  kg: number;
  custo: number;
  kgSemPreco: number;
  pessoas: number;
  registros: number;
  diasComSobra: number;
  kgPor100Atendimentos: number | null;
  custoPorAtendimento: number | null;
  tendencia: "subindo" | "caindo" | "estável";
  metaKgPeriodo: number | null;
  metaCustoPeriodo: number | null;
  excesso: number | null;
  sugestaoPercentual: number | null;
  motivo: string | null;
};

type Revisao = {
  periodo: { inicio: string; fim: string; dias: number };
  metas: { metaKgMensal: number | null; metaCustoMensal: number | null; metaKgPeriodo: number | null; metaCustoPeriodo: number | null };
  totais: { kg: number; custo: number };
  porServico: Servico[];
  porReceita: Array<{ nome: string; kg: number; custo: number; registros: number }>;
  metodologia: string;
  avisos: string[];
};

export default function RevisaoDemanda() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [tenantId, token]);
  const [dias, setDias] = useState("28");
  const [dados, setDados] = useState<Revisao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  async function carregar() {
    setErro(null);
    setCarregando(true);
    try {
      setDados(await abFetch<Revisao>(auth, `/qualidade/revisao-demanda?dias=${encodeURIComponent(dias)}`));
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

  const pior = dados?.porServico[0] ?? null;

  return (
    <AbPage
      titulo="Revisão de demanda pelas sobras"
      descricao="O que sobrou vira evidência para ajustar produção e briefing. O sistema sugere; nenhum parâmetro é alterado sem sua decisão."
      erro={erro}
      carregando={carregando && !dados}
      acoes={<Link href="/hotelaria/restaurante/sobras" className={botaoClass}>Registrar sobras</Link>}
    >
      <Card titulo="Período" descricao="Quanto maior o período, menos um dia atípico distorce a leitura.">
        <div className="flex flex-wrap items-end gap-2">
          <Campo label="Janela de análise">
            <select className={inputClass} value={dias} onChange={(evento) => setDias(evento.target.value)}>
              <option value="14">14 dias</option>
              <option value="28">28 dias</option>
              <option value="60">60 dias</option>
              <option value="90">90 dias</option>
            </select>
          </Campo>
          <button type="button" className={botaoClass} disabled={carregando} onClick={() => void carregar()}>{carregando ? "Analisando…" : "Atualizar análise"}</button>
          <Link href="/hotelaria/restaurante/configuracoes" className={botaoClass}>Metas em Parâmetros</Link>
        </div>
      </Card>

      {dados ? (
        <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Sobra no período", `${dados.totais.kg.toLocaleString("pt-BR")} kg`],
              ["Custo da sobra", `R$ ${dados.totais.custo.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`],
              ["Meta proporcional", dados.metas.metaKgPeriodo === null ? "Não definida" : `${dados.metas.metaKgPeriodo.toLocaleString("pt-BR")} kg`],
              ["Serviço crítico", pior ? `${pior.rotulo} · ${pior.kg.toLocaleString("pt-BR")} kg` : "—"],
            ].map(([rotulo, valor]) => (
              <div key={String(rotulo)} className="rounded-xl border bg-card p-4">
                <p className="text-sm text-muted-foreground">{rotulo}</p>
                <p className="mt-2 text-xl font-semibold tabular-nums">{valor}</p>
              </div>
            ))}
          </section>

          {dados.avisos.length > 0 ? (
            <ul className="list-disc rounded-lg border border-amber-200 bg-amber-50 p-3 pl-8 text-sm text-amber-900">
              {dados.avisos.map((item) => <li key={item}>{item}</li>)}
            </ul>
          ) : null}

          <Card titulo="Por serviço" descricao="Sugestão negativa = reduzir a produção/briefing naquele serviço, limitada a 15% para não reagir a um dia atípico.">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr><th className="p-2">Serviço</th><th className="p-2">Sobra</th><th className="p-2">Custo</th><th className="p-2">Pessoas</th><th className="p-2">kg/100</th><th className="p-2">Tendência</th><th className="p-2">Meta</th><th className="p-2">Excesso</th><th className="p-2">Sugestão</th><th className="p-2">Motivo</th></tr>
                </thead>
                <tbody>
                  {dados.porServico.length === 0 ? <TabelaVazia colunas={10} mensagem="Nenhuma sobra no período. Registre as sobras para a revisão funcionar." /> : dados.porServico.map((item) => (
                    <tr key={item.servico} className="border-t align-top">
                      <td className="p-2 font-medium">{item.rotulo}</td>
                      <td className="p-2 tabular-nums">{item.kg.toLocaleString("pt-BR")} kg</td>
                      <td className="p-2 tabular-nums">R$ {item.custo.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</td>
                      <td className="p-2 tabular-nums">{item.pessoas || "—"}</td>
                      <td className="p-2 tabular-nums">{item.kgPor100Atendimentos === null ? "—" : item.kgPor100Atendimentos}</td>
                      <td className="p-2">{item.tendencia === "subindo" ? "↑ subindo" : item.tendencia === "caindo" ? "↓ caindo" : "→ estável"}</td>
                      <td className="p-2 tabular-nums">{item.metaKgPeriodo === null ? "—" : `${item.metaKgPeriodo} kg`}</td>
                      <td className="p-2 tabular-nums">{item.excesso === null ? "—" : `${item.excesso} kg`}</td>
                      <td className="p-2 font-semibold tabular-nums">{item.sugestaoPercentual === null ? "—" : `${item.sugestaoPercentual}%`}</td>
                      <td className="p-2 text-xs text-muted-foreground">{item.motivo ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{dados.metodologia}. A sugestão <strong>não</strong> é aplicada automaticamente; ajuste a produção ou os parâmetros e registre a decisão.</p>
          </Card>

          <Card titulo="Maiores sobras por item/receita" descricao="Priorize a revisão de porção, rendimento ou aceitação destes itens.">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr><th className="p-2">Item</th><th className="p-2">Sobra</th><th className="p-2">Custo</th><th className="p-2">Registros</th></tr>
                </thead>
                <tbody>
                  {dados.porReceita.length === 0 ? <TabelaVazia colunas={4} mensagem="Sem registros." /> : dados.porReceita.map((item) => (
                    <tr key={item.nome} className="border-t">
                      <td className="p-2">{item.nome}</td>
                      <td className="p-2 tabular-nums">{item.kg.toLocaleString("pt-BR")} kg</td>
                      <td className="p-2 tabular-nums">R$ {item.custo.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</td>
                      <td className="p-2 tabular-nums">{item.registros}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card titulo="Como isso volta para a demanda" descricao="Fluxo fechado, sempre com decisão humana.">
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              <li>As sobras são registradas por serviço, item, peso e custo.</li>
              <li>Esta análise compara com os briefings e com a meta do período.</li>
              <li>O gestor aplica o ajuste na produção/briefing (ou muda a meta) em Parâmetros.</li>
              <li>O planejamento mensal e as compras usam o briefing ajustado; a próxima análise mostra se o desperdício caiu.</li>
            </ol>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link href="/hotelaria/restaurante/configuracoes" className={botaoClass}>Ajustar parâmetros/metas</Link>
              <Link href="/hotelaria/restaurante/planejamento-mensal" className={botaoClass}>Planejamento mensal</Link>
              <Link href="/hotelaria/restaurante/desperdicios" className={botaoClass}>Indicadores de desperdício</Link>
            </div>
          </Card>
        </>
      ) : null}
    </AbPage>
  );
}
