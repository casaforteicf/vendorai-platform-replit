import { useEffect, useMemo, useState } from "react";
import { Check, Loader2, Trash2, Wand2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, mensagemApi } from "@/lib/ab/http";
import { AbPage, Card, TabelaVazia } from "@/components/ab/AbPage";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";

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

type ItemPendente = { id: string; fichaId: string; fichaNome: string; motivo: string };
type CardapioPendente = { id: string; data: string; servico: string; itens: ItemPendente[] };
type Detalhe = { cardapios: CardapioPendente[]; fichas: Array<{ id: string; nome: string }> };

const ESTILO: Record<Recomendacao["prioridade"], string> = {
  critico: "border-red-500/30 bg-red-500/10",
  alto: "border-amber-500/30 bg-amber-500/10",
  medio: "border-blue-500/30 bg-blue-500/10",
  baixo: "border-border bg-muted/40",
};

function partesCardapio(origem: string) {
  const [tipo, data, ...resto] = origem.split(":");
  if (tipo !== "cardapio_sem_ficha" || !data || resto.length === 0) return null;
  return { data, servico: resto.join(":") };
}

export default function Recomendacoes() {
  const { user, token } = useAuth();
  const { toast } = useToast();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);
  const [dados, setDados] = useState<Resposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [executando, setExecutando] = useState<Recomendacao | null>(null);
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [detalheErro, setDetalheErro] = useState<string | null>(null);
  const [abrindo, setAbrindo] = useState(false);
  const [resolvendo, setResolvendo] = useState<string | null>(null);
  const [fichasSel, setFichasSel] = useState<Record<string, string>>({});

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

  async function carregarDetalhe(item: Recomendacao) {
    const partes = partesCardapio(item.origem);
    if (!partes) return;
    setAbrindo(true);
    setDetalheErro(null);
    setDetalhe(null);
    try {
      const resposta = await abFetch<Detalhe>(
        auth,
        `/recomendacoes/cardapio?data=${encodeURIComponent(partes.data)}&servico=${encodeURIComponent(partes.servico)}`,
      );
      setDetalhe(resposta);
      setFichasSel({});
    } catch (falha) {
      setDetalheErro(mensagemApi(falha));
    } finally {
      setAbrindo(false);
    }
  }

  async function abrir(item: Recomendacao) {
    setExecutando(item);
    await carregarDetalhe(item);
  }

  async function aplicar(cardapioId: string, itemId: string, acao: "vincular" | "remover") {
    setResolvendo(itemId);
    try {
      const fichaId = acao === "vincular" ? fichasSel[itemId] ?? detalhe?.fichas[0]?.id : undefined;
      if (acao === "vincular" && !fichaId) throw new Error("Escolha uma ficha válida.");
      await abFetch(auth, "/recomendacoes/cardapio/resolver", {
        method: "POST",
        body: JSON.stringify({ cardapioId, itemId, acao, fichaId }),
      });
      toast({
        title: acao === "vincular" ? "Ficha vinculada" : "Prato removido do cardápio",
        description: acao === "vincular" ? "O item agora usa uma ficha válida." : "O item saiu deste cardápio.",
      });
      await Promise.all([carregar(), executando ? carregarDetalhe(executando) : Promise.resolve()]);
    } catch (falha) {
      toast({ title: "Não foi possível resolver", description: mensagemApi(falha), variant: "destructive" });
    } finally {
      setResolvendo(null);
    }
  }

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId]);

  return (
    <AbPage
      titulo="Recomendações do Vendi"
      descricao="Ações priorizadas, derivadas dos alertas determinísticos e das pendências reais do hotel. O Vendi explica o que fazer e executa a correção quando você aprova."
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
          {(dados?.recomendacoes ?? []).map((item, indice) => {
            const cardapio = partesCardapio(item.origem);
            return (
              <article key={`${item.origem}-${indice}`} className={`rounded-lg border p-4 ${ESTILO[item.prioridade]}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide">{item.prioridade} · {item.origem}</p>
                    <h3 className="mt-1 font-semibold">{item.titulo}</h3>
                    <p className="mt-1 text-sm">{item.acao}</p>
                  </div>
                  {cardapio ? (
                    <Button size="sm" variant="outline" className="shrink-0" onClick={() => void abrir(item)}>
                      <Wand2 className="mr-1.5 h-4 w-4" />
                      Executar
                    </Button>
                  ) : null}
                </div>
              </article>
            );
          })}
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

      <Dialog open={Boolean(executando)} onOpenChange={(aberto) => { if (!aberto) { setExecutando(null); setDetalhe(null); setDetalheErro(null); } }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Executar correção</DialogTitle>
            <DialogDescription>{executando?.titulo}. Vincule uma ficha válida ou remova o prato deste cardápio.</DialogDescription>
          </DialogHeader>
          {abrindo ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando cardápio…</p>
          ) : detalheErro ? (
            <p className="text-sm text-destructive">{detalheErro}</p>
          ) : detalhe && detalhe.cardapios.length === 0 ? (
            <p className="text-sm text-muted-foreground">Cardápio não encontrado para esta data/serviço.</p>
          ) : (
            <div className="max-h-[60vh] space-y-4 overflow-auto">
              {(detalhe?.cardapios ?? []).map((cardapio) => (
                <section key={cardapio.id} className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{cardapio.data} · {cardapio.servico}</p>
                  {cardapio.itens.length === 0 ? (
                    <p className="flex items-center gap-2 text-sm text-emerald-600"><Check className="h-4 w-4" />Nada pendente neste cardápio.</p>
                  ) : cardapio.itens.map((item) => (
                    <div key={item.id} className="rounded-lg border p-3">
                      <p className="font-medium">{item.fichaNome}</p>
                      <p className="text-xs text-muted-foreground">{item.motivo}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Select
                          value={fichasSel[item.id] ?? detalhe?.fichas[0]?.id ?? ""}
                          onValueChange={(valor) => setFichasSel((atual) => ({ ...atual, [item.id]: valor }))}
                        >
                          <SelectTrigger className="h-8 w-56"><SelectValue placeholder="Escolher ficha" /></SelectTrigger>
                          <SelectContent>
                            {(detalhe?.fichas ?? []).map((ficha) => <SelectItem key={ficha.id} value={ficha.id}>{ficha.nome}</SelectItem>)}
                          </SelectContent>
                        </Select>
                        <Button size="sm" onClick={() => void aplicar(cardapio.id, item.id, "vincular")} disabled={resolvendo === item.id || !(detalhe?.fichas.length)}>
                          {resolvendo === item.id ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Check className="mr-1.5 h-4 w-4" />}
                          Vincular
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => void aplicar(cardapio.id, item.id, "remover")} disabled={resolvendo === item.id}>
                          <Trash2 className="mr-1.5 h-4 w-4" />
                          Remover
                        </Button>
                      </div>
                    </div>
                  ))}
                </section>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </AbPage>
  );
}
