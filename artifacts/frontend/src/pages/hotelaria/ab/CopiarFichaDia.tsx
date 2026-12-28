import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { criarFicha, mensagemDoErro, type AbAuth, type FichaTecnica } from "@/lib/ab/client";

type Props = {
  auth: AbAuth;
  ficha: FichaTecnica;
  data: string;
  fechar: () => void;
  aplicar: (nova: FichaTecnica) => void;
};

export default function CopiarFichaDia({auth, ficha, data, fechar, aplicar}: Props) {
  const [itens, definir] = useState(ficha.insumos);
  const [erro, falhou] = useState("");
  const [ocupado, aguardar] = useState(false);
  const trava = useRef(false);
  const alterada = useRef(false);
  function sair() {
    if (!trava.current && (!alterada.current || window.confirm("Descartar a edição desta receita?"))) fechar();
  }
  return <Dialog open onOpenChange={aberto => { if (!aberto) sair(); }}>
    <DialogContent data-copia-dia="">
      <DialogTitle>Editar insumos</DialogTitle>
      <DialogDescription>Crie uma ficha no catálogo sem alterar a original. Depois, salve o cardápio para aplicar a troca nesta data.</DialogDescription>
      <form onChange={()=>{ alterada.current=true; }} onSubmit={async ev => {
        ev.preventDefault();
        if (trava.current) return;
        const dados = new FormData(ev.currentTarget);
        const nome = String(dados.get("nome")).trim();
        const insumos = itens.map((item,i) => {
          const insumoNome = String(dados.get("item"+i)).trim();
          const unidadeBase = String(dados.get("unidade"+i)) as typeof item.unidadeBase;
          return {
            insumoNome, unidadeBase,
            insumoId: insumoNome === item.insumoNome && unidadeBase === item.unidadeBase ? item.insumoId : null,
            quantidadePorPorcao: Number(dados.get("quantidade"+i)),
            fatorCorrecao: Number(dados.get("fator"+i)),
          };
        });
        if (!nome || nome === ficha.nome || !insumos.length || insumos.some(i=>!i.insumoNome))
          return falhou("Informe outro nome para a cópia e preencha os insumos.");
        if (new Set(insumos.map(i=>i.insumoNome.toLowerCase())).size !== itens.length)
          return falhou("Há insumos repetidos.");
        if (insumos.some(i=>!i.insumoId) && !window.confirm("Há insumos sem vínculo com o estoque. O custo pode ficar parcial. Criar a ficha?")) return;
        trava.current = true;
        aguardar(true);
        falhou("");
        try {
          aplicar(await criarFicha(auth, {nome, insumos, rendimentoPorcoes:Number(ficha.rendimentoPorcoes),
            observacoes:ficha.observacoes, modoPreparo:ficha.modoPreparo}));
        } catch (e) {
          falhou(mensagemDoErro(e));
        } finally {
          trava.current=false;
          aguardar(false);
        }
      }}>
        <fieldset disabled={ocupado}>
          <label>Nome da cópia<input name="nome" required defaultValue={ficha.nome+" · "+data.split("-").reverse().join("/")}/></label>
          {itens.map((item,i)=><div className="sd-part" key={item.id}>
            <label>Insumo<input name={"item"+i} required defaultValue={item.insumoNome}/></label>
            <label>Por porção<input name={"quantidade"+i} required type="number" min="0.0001" step="any" defaultValue={item.quantidadePorPorcao}/></label>
            <label>Unidade<select name={"unidade"+i} defaultValue={item.unidadeBase}>
              <option>g</option><option>ml</option><option>un</option>
            </select></label>
            <label>Fator<input name={"fator"+i} required type="number" min="0.0001" step="any" defaultValue={item.fatorCorrecao}/></label>
            <button type="button" onClick={()=>{alterada.current=true; definir(itens.filter(x=>x!==item));}}>Retirar</button>
          </div>)}
          <button type="button" onClick={()=>{alterada.current=true; definir([...itens, {id:crypto.randomUUID(), fichaId:ficha.id, insumoId:null, insumoNome:"", unidadeBase:"g", quantidadePorPorcao:"", fatorCorrecao:"1", ordem:itens.length}]);}}>+ Adicionar insumo</button>
          {erro && <p role="alert">{erro}</p>}
          <div className="sd-row"><button type="button" onClick={sair}>Cancelar</button>
            <button type="submit">{ocupado?"Criando…":"Criar cópia no catálogo"}</button></div>
        </fieldset>
      </form>
    </DialogContent>
  </Dialog>;
}
