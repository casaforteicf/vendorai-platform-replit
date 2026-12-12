import { useEffect, useState } from "react";
import { Check, Loader2, Trash2 } from "lucide-react";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, mensagemApi } from "@/lib/ab/http";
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

type ItemPendente = { id: string; fichaId: string; fichaNome: string; motivo: string };
type CardapioPendente = { id: string; data: string; servico: string; itens: ItemPendente[] };
type Detalhe = { cardapios: CardapioPendente[]; fichas: Array<{ id: string; nome: string }> };

export function partesCardapio(origem: string) {
  const [tipo, data, ...resto] = origem.split(":");
  if (tipo.toLowerCase() !== "cardapio_sem_ficha" || !data || resto.length === 0) return null;
  return { data, servico: resto.join(":") };
}

export default function ResolverRecomendacao({ auth, origem, titulo, fechar, aoResolver }: { auth: AbAuth; origem: string; titulo: string; fechar: () => void; aoResolver: () => Promise<void> }) {
  const { toast } = useToast();
  const executando: Recomendacao = { prioridade: "alto", origem, titulo, acao: "" };
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [detalheErro, setDetalheErro] = useState<string | null>(null);
  const [abrindo, setAbrindo] = useState(false);
  const [resolvendo, setResolvendo] = useState<string | null>(null);
  const [fichasSel, setFichasSel] = useState<Record<string, string>>({});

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

  async function aplicar(cardapioId: string, itemId: string, acao: "vincular" | "remover") {
    setResolvendo(itemId);
    try {
      const fichaId = acao === "vincular" ? fichasSel[itemId] : undefined;
      if (acao === "vincular" && !fichaId) throw new Error("Escolha uma ficha válida.");
      await abFetch(auth, "/recomendacoes/cardapio/resolver", {
        method: "POST",
        body: JSON.stringify({ cardapioId, itemId, acao, fichaId }),
      });
      toast({
        title: acao === "vincular" ? "Ficha vinculada" : "Prato removido do cardápio",
        description: acao === "vincular" ? "O item agora usa uma ficha válida." : "O item saiu deste cardápio.",
      });
      await Promise.all([aoResolver(), carregarDetalhe(executando)]);
    } catch (falha) {
      toast({ title: "Não foi possível resolver", description: mensagemApi(falha), variant: "destructive" });
    } finally {
      setResolvendo(null);
    }
  }

  useEffect(() => {
    void carregarDetalhe(executando);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId, origem]);

  return (
      <Dialog open onOpenChange={(aberto) => { if (!aberto) fechar(); }}>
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
                          value={fichasSel[item.id] ?? ""}
                          onValueChange={(valor) => setFichasSel((atual) => ({ ...atual, [item.id]: valor }))}
                        >
                          <SelectTrigger className="h-8 w-56"><SelectValue placeholder="Escolher ficha" /></SelectTrigger>
                          <SelectContent>
                            {(detalhe?.fichas ?? []).map((ficha) => <SelectItem key={ficha.id} value={ficha.id}>{ficha.nome}</SelectItem>)}
                          </SelectContent>
                        </Select>
                        <Button size="sm" onClick={() => void aplicar(cardapio.id, item.id, "vincular")} disabled={resolvendo === item.id || !fichasSel[item.id]}>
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
  );
}
