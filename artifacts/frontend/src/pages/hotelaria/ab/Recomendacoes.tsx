import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, mensagemApi } from "@/lib/ab/http";
import { AbPage, Card, TabelaVazia } from "@/components/ab/AbPage";

type Recomendacao = {
  prioridade: "critico" | "alto" | "medio" | "baixo";
  origem: string;
  titulo: string;
  acao: string;
};

type Resposta = {
  data: string;
  recomendacoes: Recomendacao[];
  resumo: { criticos: number; altos: number; medios: number };
  evidencias: { tabelas: string[]; periodo?: { inicio: string; fim: string } };
};

const ESTILO: Record<Recomendacao["prioridade"], string> = {
  critico: "border-red-500/30 bg-red-500/10",
  alto: "border-amber-500/30 bg-amber-500/10",
  medio: "border-blue-500/30 bg-blue-500/10",
  baixo: "border-border bg-muted/40",
};

export default function Recomendacoes() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);
  const [dados, setDados] = useState<Resposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      setDados(await abFetch<Resposta>(auth, "/recomendacoes"));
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

  return (
    <AbPage
      titulo="Recomendações do Vendi"
      descricao="Ações priorizadas, derivadas dos alertas determinísticos e das pendências reais do hotel. O Vendi explica o que fazer; a decisão continua humana."
      erro={erro}
      carregando={carregando && !dados}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          ["Críticos", dados?.resumo.criticos ?? 0],
          ["Altos", dados?.resumo.altos ?? 0],
          ["Médios", dados?.resumo.medios ?? 0],
        ].map(([rotulo, valor]) => (
          <div key={String(rotulo)} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{rotulo}</p>
            <p className="mt-2 text-3xl font-semibold tabular-nums">{String(valor)}</p>
          </div>
        ))}
      </div>

      <Card titulo="Plano sugerido" descricao={dados ? `Baseado nos dados de ${dados.data}.` : "Consultando a operação."}>
        {dados && dados.recomendacoes.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma recomendação: os indicadores disponíveis não apontam pendência.</p> : null}
        <div className="grid gap-3">
          {(dados?.recomendacoes ?? []).map((item, indice) => (
            <article key={`${item.origem}-${indice}`} className={`rounded-lg border p-4 ${ESTILO[item.prioridade]}`}>
              <p className="text-xs font-semibold uppercase tracking-wide">{item.prioridade} · {item.origem}</p>
              <h3 className="mt-1 font-semibold">{item.titulo}</h3>
              <p className="mt-1 text-sm">{item.acao}</p>
            </article>
          ))}
        </div>
      </Card>

      <Card titulo="Origem das recomendações" descricao="Rastreabilidade exigida para qualquer número gerencial.">
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground"><tr><th className="p-2">Tabelas consultadas</th><th className="p-2">Período</th></tr></thead>
          <tbody>
            <tr className="border-t">
              <td className="p-2">{(dados?.evidencias.tabelas ?? []).join(", ") || "—"}</td>
              <td className="p-2">{dados?.evidencias.periodo ? `${dados.evidencias.periodo.inicio} a ${dados.evidencias.periodo.fim}` : dados?.data ?? "—"}</td>
            </tr>
            {!dados && <TabelaVazia colunas={2} mensagem="Aguardando consulta." />}
          </tbody>
        </table>
      </Card>
    </AbPage>
  );
}
