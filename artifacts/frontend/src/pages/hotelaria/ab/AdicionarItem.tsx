import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { mensagemDoErro, type AbAuth } from "@/lib/ab/client";
import { abFetch } from "@/lib/ab/http";
import type { AlvoItem } from "./EditorItemCardapio";

export const diasModelo = ["todos os dias", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado", "domingo"];
type Item = { id:string; item:string; tipo:string; diaSemana:number|null; ativo?:boolean };
const campo = "mt-1 block w-full rounded-md border bg-background p-2";
const chave = (s:string) => s.trim().replace(/^\d+\s*[.-]\s*/, "").replace(/\s+/g," ").toLocaleLowerCase("pt-BR");

export function AdicionarItem({auth, matrizId, modelo, data, servico, abrir, disabled}: {
  auth:AbAuth; matrizId:string; modelo:string; data:string; servico:string; abrir:(item:AlvoItem)=>void; disabled?:boolean;
}) {
  const [aberto, mostrar] = useState(false);
  const [nome, renomear] = useState("");
  const [grupo, agrupar] = useState("");
  const [itens, preencher] = useState<Item[] | null>(null);
  const [erro, avisar] = useState("");
  const [ocupado, aguardar] = useState(false);
  const trava = useRef(false);
  const dia = new Date(data+"T12:00:00Z").getUTCDay() || 7;
  const rota = "/cardapios/matrizes/"+encodeURIComponent(matrizId);
  const refeitorio = servico.startsWith("refeitorio");
  async function iniciar() {
    if (trava.current) return;
    trava.current = true;
    renomear(""); agrupar(""); avisar(""); mostrar(true); aguardar(true);
    try {
      const resposta = await abFetch<{itens:Item[]}>(auth,rota);
      preencher(resposta.itens.filter(i=>i.ativo!==false && (i.diaSemana===null || i.diaSemana===dia)));
    } catch(e) { avisar(mensagemDoErro(e)); preencher(null); }
    finally { trava.current=false; aguardar(false); }
  }
  async function adicionar() {
    if (!itens || !nome.trim() || trava.current) return;
    if (itens.some(i=>chave(i.item)===chave(nome))) { avisar("Esse item já está no cardápio deste dia."); return; }
    trava.current=true; aguardar(true); avisar("");
    try {
      const {item} = await abFetch<{item:Item}>(auth,rota+"/itens",{
        method:"POST", body: JSON.stringify({item:nome.trim(), tipo:grupo.trim() || "Outros",
          diaSemana:dia, secao:refeitorio ? "refeitorio" : "buffet"}),
      });
      mostrar(false);
      abrir({matrizId,matrizItemId:item.id,item:item.item});
    } catch(e) { avisar(mensagemDoErro(e)); }
    finally { trava.current=false; aguardar(false); }
  }
  return <div className="no-print my-2 print:hidden">
    <button type="button" disabled={disabled || ocupado} className="rounded-md border border-primary px-3 py-1.5 text-sm font-semibold text-primary" onClick={iniciar}>+ Adicionar item</button>
    <Dialog open={aberto} onOpenChange={v=>{if(!ocupado) mostrar(v);}}>
      <DialogContent className="no-print print:hidden sm:max-w-md">
        <DialogTitle>Adicionar item</DialogTitle>
        <DialogDescription>{modelo} · Repete semanalmente ({diasModelo[dia]}). O item ficará salvo no modelo semanal. Em seguida, defina o preço ou a receita.</DialogDescription>
        <form className="space-y-3 text-sm" onSubmit={e=>{e.preventDefault(); void adicionar();}}>
          <label className="block">Nome do item<input required maxLength={120} value={nome} disabled={ocupado || !itens} className={campo} onChange={e=>{renomear(e.target.value); avisar("");}}/></label>
          <label className="block">Grupo (opcional)<input list={"grupos-"+matrizId+data} className={campo} maxLength={120} disabled={ocupado} placeholder="Outros" value={grupo} onChange={e=>agrupar(e.target.value)}/></label>
          <datalist id={"grupos-"+matrizId+data}>{Array.from(new Set((itens ?? []).map(i=>i.tipo).filter(Boolean))).map(t=><option key={t} value={t}/>)}</datalist>
          {erro && <p role="alert" className="text-destructive">{erro}</p>}
          <div className="flex justify-end gap-3">
            <button type="button" disabled={ocupado} onClick={()=>mostrar(false)}>Cancelar</button>
            <button type="submit" disabled={ocupado || !itens || !nome.trim()} className="rounded-md bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50">Adicionar e abrir</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}
