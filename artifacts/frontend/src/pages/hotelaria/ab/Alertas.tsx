import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, formatarDataBR, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, botaoPrimarioClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

type Gravidade = "critico" | "alto" | "medio" | "baixo";
type Situacao = "aberto" | "reconhecido" | "resolvido" | "ignorado";

type Alerta = {
  id: string;
  chave: string;
  origem: string;
  gravidade: Gravidade;
  titulo: string;
  detalhe: string;
  responsavel: string | null;
  recomendacao: string | null;
  prazoEm: string | null;
  situacao: Situacao;
  primeiraDeteccao: string;
  ultimaDeteccao: string;
};

const CORES: Record<Gravidade, string> = {
  critico: "border-red-500/30 bg-red-500/10 text-red-900 dark:text-red-200",
  alto: "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200",
  medio: "border-blue-500/30 bg-blue-500/10 text-blue-900 dark:text-blue-200",
  baixo: "border-border bg-muted/40 text-foreground",
};

const ROTULOS: Record<Gravidade, string> = { critico: "Crítico", alto: "Alto", medio: "Médio", baixo: "Baixo" };

export default function Alertas() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);
  const [alertas, setAlertas] = useState<Alerta[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [filtro, setFiltro] = useState<{ situacao: Situacao | ""; gravidade: Gravidade | "" }>({ situacao: "aberto", gravidade: "" });

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      const parametros = new URLSearchParams();
      if (filtro.situacao) parametros.set("situacao", filtro.situacao);
      if (filtro.gravidade) parametros.set("gravidade", filtro.gravidade);
      const dados = await abFetch<{ alertas: Alerta[] }>(auth, `/alertas?${parametros.toString()}`);
      setAlertas(dados.alertas);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId, filtro.situacao, filtro.gravidade]);

  async function recalcular() {
    setCarregando(true);
    setErro(null);
    setAviso(null);
    try {
      const resultado = await abFetch<{ detectados: number; novos: number; atualizados: number }>(auth, "/alertas/recalcular", { method: "POST", body: "{}" });
      setAviso(`${resultado.detectados} regra(s) avaliada(s): ${resultado.novos} novo(s), ${resultado.atualizados} atualizado(s).`);
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setCarregando(false);
    }
  }

  async function atualizar(alerta: Alerta, situacao: Situacao) {
    setErro(null);
    try {
      await abFetch(auth, `/alertas/${alerta.id}`, { method: "PATCH", body: JSON.stringify({ situacao }) });
      setAlertas((lista) => lista.map((item) => item.id === alerta.id ? { ...item, situacao } : item));
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  return (
    <AbPage
      titulo="Central de alertas"
      descricao="Riscos operacionais calculados a partir dos dados reais. Cada alerta tem origem, gravidade, responsável sugerido, recomendação e prazo."
      erro={erro}
      aviso={aviso}
      carregando={carregando && alertas.length === 0}
      acoes={<button type="button" className={botaoPrimarioClass} onClick={() => void recalcular()} disabled={carregando}>Recalcular alertas</button>}
    >
      <Card titulo="Filtros" descricao="A situação é definida por uma pessoa; a detecção é recalculada automaticamente.">
        <div className="flex flex-wrap gap-3">
          <Campo label="Situação">
            <select className={inputClass} value={filtro.situacao} onChange={(event) => setFiltro((atual) => ({ ...atual, situacao: event.target.value as Situacao | "" }))}>
              <option value="">Todas</option>
              <option value="aberto">Aberto</option>
              <option value="reconhecido">Reconhecido</option>
              <option value="resolvido">Resolvido</option>
              <option value="ignorado">Ignorado</option>
            </select>
          </Campo>
          <Campo label="Gravidade">
            <select className={inputClass} value={filtro.gravidade} onChange={(event) => setFiltro((atual) => ({ ...atual, gravidade: event.target.value as Gravidade | "" }))}>
              <option value="">Todas</option>
              <option value="critico">Crítico</option>
              <option value="alto">Alto</option>
              <option value="medio">Médio</option>
              <option value="baixo">Baixo</option>
            </select>
          </Campo>
        </div>
      </Card>

      <div className="grid gap-3">
        {alertas.length === 0 && !carregando ? <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">Nenhum alerta com os filtros atuais. Se ainda não recalculou hoje, use “Recalcular alertas”.</p> : null}
        {alertas.map((alerta) => (
          <article key={alerta.id} className={`rounded-xl border p-4 ${CORES[alerta.gravidade]}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide">{ROTULOS[alerta.gravidade]} · {alerta.origem}</p>
                <h3 className="mt-1 text-lg font-semibold">{alerta.titulo}</h3>
              </div>
              <span className="rounded-full border bg-background/60 px-2 py-1 text-xs">{alerta.situacao}</span>
            </div>
            <p className="mt-2 text-sm">{alerta.detalhe}</p>
            {alerta.recomendacao ? <p className="mt-2 text-sm"><strong>Recomendação:</strong> {alerta.recomendacao}</p> : null}
            <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-4">
              <div><dt className="opacity-70">Responsável sugerido</dt><dd className="font-medium">{alerta.responsavel ?? "—"}</dd></div>
              <div><dt className="opacity-70">Prazo</dt><dd className="font-medium">{alerta.prazoEm ? formatarDataBR(alerta.prazoEm) : "—"}</dd></div>
              <div><dt className="opacity-70">Primeira detecção</dt><dd className="font-medium">{alerta.primeiraDeteccao.slice(0, 10)}</dd></div>
              <div><dt className="opacity-70">Última detecção</dt><dd className="font-medium">{alerta.ultimaDeteccao.slice(0, 10)}</dd></div>
            </dl>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={botaoClass} onClick={() => void atualizar(alerta, "reconhecido")} disabled={alerta.situacao === "reconhecido"}>Reconhecer</button>
              <button type="button" className={botaoClass} onClick={() => void atualizar(alerta, "resolvido")} disabled={alerta.situacao === "resolvido"}>Resolver</button>
              <button type="button" className={botaoClass} onClick={() => void atualizar(alerta, "ignorado")} disabled={alerta.situacao === "ignorado"}>Ignorar</button>
              <button type="button" className={botaoClass} onClick={() => void atualizar(alerta, "aberto")} disabled={alerta.situacao === "aberto"}>Reabrir</button>
            </div>
          </article>
        ))}
      </div>

      <Card titulo="Como a central funciona" descricao="Sem caixa-preta: cada alerta nasce de uma regra e dos dados do hotel.">
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground"><tr><th className="p-2">Origem</th><th className="p-2">Gatilho</th></tr></thead>
          <tbody>
            {[
              ["estoque", "Saldo elegível abaixo do mínimo ou zerado"],
              ["validade", "Lote vencido ou vencendo dentro do prazo configurado"],
              ["cmv", "CMV% acima da meta (quando há receita atribuível)"],
              ["desperdicio", "Peso ou custo de sobra acima da meta"],
              ["cardapio", "Prato sem ficha técnica válida"],
              ["compras", "Entrega prevista vencida"],
              ["equipamentos", "Ocupação acima de 90% da janela"],
              ["dados", "Ficha/cadastro incompleto que impede cálculo"],
            ].map(([origem, gatilho]) => <tr key={origem} className="border-t"><td className="p-2 font-medium">{origem}</td><td className="p-2">{gatilho}</td></tr>)}
            {alertas.length === 0 && <TabelaVazia colunas={2} mensagem="" />}
          </tbody>
        </table>
      </Card>
    </AbPage>
  );
}
