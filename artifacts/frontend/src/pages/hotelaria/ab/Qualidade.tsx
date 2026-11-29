import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, formatarDataBR, formatarNumero, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, Campo, Card, inputClass } from "@/components/ab/AbPage";

type Sobra = {
  id: string; data: string; insumoNome: string; pesoKg: string; motivo: string;
  classificacao: string | null; destino: string | null; aprovacaoStatus: string; condicaoSanitaria: string | null;
};

const CLASSIFICACOES = [
  ["sobra_nao_exposta", "Sobra não exposta"],
  ["sobra_buffet_exposto", "Sobra de buffet exposto"],
  ["resto_prato", "Resto de prato"],
  ["perda_preparacao", "Perda de preparação"],
  ["erro_producao", "Erro de produção"],
  ["produto_vencido", "Produto vencido"],
  ["produto_deteriorado", "Produto deteriorado"],
  ["nao_conformidade", "Não conformidade"],
] as const;

const DESTINOS = [
  ["descarte", "Descarte"],
  ["avaliacao_tecnica", "Avaliação técnica"],
  ["armazenamento_autorizado", "Armazenamento autorizado"],
  ["transferencia_autorizada", "Transferência autorizada"],
  ["refeitorio", "Refeitório (quando permitido)"],
  ["confeitaria", "Confeitaria (quando permitido)"],
  ["transformacao", "Transformação em outra preparação"],
] as const;

export default function Qualidade() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [tenantId, token]);
  const [registros, setRegistros] = useState<Sobra[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [parecer, setParecer] = useState<Record<string, { classificacao: string; destino: string; condicaoSanitaria: string }>>({});

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      const dados = await abFetch<{ registros: Sobra[] }>(auth, "/qualidade/sobras?aprovacao=pendente");
      setRegistros(dados.registros);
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

  function estado(item: Sobra) {
    return parecer[item.id] ?? {
      classificacao: item.classificacao ?? "sobra_buffet_exposto",
      destino: item.destino ?? "avaliacao_tecnica",
      condicaoSanitaria: item.condicaoSanitaria ?? "",
    };
  }

  async function decidir(item: Sobra, aprovacaoStatus: "aprovado" | "rejeitado") {
    setErro(null);
    setAviso(null);
    try {
      const dados = estado(item);
      await abFetch(auth, `/qualidade/sobras/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          aprovacaoStatus,
          classificacao: dados.classificacao,
          destino: aprovacaoStatus === "rejeitado" ? "descarte" : dados.destino,
          condicaoSanitaria: dados.condicaoSanitaria || null,
        }),
      });
      setAviso(aprovacaoStatus === "aprovado" ? "Sobra aprovada com destinação registrada." : "Sobra rejeitada; destinação forçada para descarte.");
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  return (
    <AbPage
      titulo="Qualidade e aprovação sanitária"
      descricao="A sobra nasce pendente. Nenhum reaproveitamento é automático: o parecer técnico registra classificação, condição sanitária e destinação."
      erro={erro}
      aviso={aviso}
      carregando={carregando && registros.length === 0}
    >
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
        <p className="font-semibold">Bloqueio sanitário</p>
        <p className="mt-1 text-muted-foreground">
          As sugestões de destinação dos documentos de cardápio não são autorização sanitária. Produto vencido, deteriorado ou sem condição
          comprovada não pode ser reaproveitado — o sistema não ignora esse bloqueio.
        </p>
      </div>

      <Card titulo="Sobras aguardando parecer" descricao="A decisão é humana e fica registrada com usuário e data.">
        {registros.length === 0 && !carregando ? <p className="text-sm text-muted-foreground">Nenhuma sobra pendente de avaliação.</p> : null}
        <div className="space-y-4">
          {registros.map((item) => {
            const dados = estado(item);
            return (
              <article key={item.id} className="rounded-lg border p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold">{item.insumoNome}</h3>
                    <p className="text-sm text-muted-foreground">{formatarDataBR(item.data)} · {formatarNumero(Number(item.pesoKg), 3)} kg · motivo registrado: {item.motivo}</p>
                  </div>
                  <span className="rounded-full border px-2 py-1 text-xs">{item.aprovacaoStatus}</span>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  <Campo label="Classificação">
                    <select className={inputClass} value={dados.classificacao} onChange={(event) => setParecer((atual) => ({ ...atual, [item.id]: { ...dados, classificacao: event.target.value } }))}>
                      {CLASSIFICACOES.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
                    </select>
                  </Campo>
                  <Campo label="Destinação">
                    <select className={inputClass} value={dados.destino} onChange={(event) => setParecer((atual) => ({ ...atual, [item.id]: { ...dados, destino: event.target.value } }))}>
                      {DESTINOS.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
                    </select>
                  </Campo>
                  <Campo label="Condição sanitária"><input className={inputClass} value={dados.condicaoSanitaria} onChange={(event) => setParecer((atual) => ({ ...atual, [item.id]: { ...dados, condicaoSanitaria: event.target.value } }))} placeholder="Temperatura, tempo de exposição, aspecto" /></Campo>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className={botaoClass} onClick={() => void decidir(item, "aprovado")}>Aprovar destinação</button>
                  <button type="button" className={botaoClass} onClick={() => void decidir(item, "rejeitado")}>Rejeitar e descartar</button>
                </div>
              </article>
            );
          })}
        </div>
      </Card>

      <Card titulo="Classificações aceitas" descricao="A mesma taxonomia usada pelos indicadores de desperdício.">
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground"><tr><th className="p-2">Código</th><th className="p-2">Descrição</th></tr></thead>
          <tbody>
            {CLASSIFICACOES.map(([valor, rotulo]) => <tr key={valor} className="border-t"><td className="p-2 font-mono text-xs">{valor}</td><td className="p-2">{rotulo}</td></tr>)}
          </tbody>
        </table>
      </Card>
    </AbPage>
  );
}
