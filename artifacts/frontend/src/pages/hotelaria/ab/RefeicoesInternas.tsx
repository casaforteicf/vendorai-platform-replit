import { useEffect, useState } from "react";
import { mensagemDoErro, type AbAuth } from "@/lib/ab/client";
import { abFetch } from "@/lib/ab/http";

export function RefeicoesInternas({auth,data,atualizar}:{auth:AbAuth;data:string;atualizar:()=>void}){
  const [valores,setValores]=useState<Record<string,unknown>>({});
  const [carregado,pronto]=useState(false);
  const [aviso,informar]=useState("");
  const [ocupado,salvando]=useState(false);
  useEffect(()=>{
    let ativo=true;
    pronto(false);
    abFetch<{parametros:{valores:Record<string,unknown>}}>(auth,"/configuracoes")
      .then(r=>{if(ativo){setValores(r.parametros.valores);pronto(true);}})
      .catch(e=>{if(ativo)informar(mensagemDoErro(e));});
    return ()=>{ativo=false;};
  },[auth,data]);
  async function gravar(chave:string,valor:number|string){
    salvando(true); informar("");
    try{
      await abFetch(auth,"/configuracoes/parametros",{method:"PUT",body:JSON.stringify({chave,valor})});
      setValores(v=>({...v,[chave]:valor}));
      informar("Quantidade salva. O ajuste da data tem prioridade sobre o padrão.");
      atualizar();
    }catch(e){informar(mensagemDoErro(e));}finally{salvando(false);}
  }
  return <details className="rounded border p-3 text-sm print:hidden">
    <summary className="cursor-pointer font-medium">Refeitório e marmitas</summary>
    <p className="my-2">O padrão vale para todos os dias. Use zero para suspender uma refeição.</p>
    {carregado && [["demanda.funcionarios_refeicao","Almoço de colaboradores"],["demanda.marmitas_jantar","Marmitas do jantar"]].map(([k,label])=>
      <fieldset key={k} disabled={ocupado} className="mb-3">
        <legend className="font-semibold">{label}</legend>
        {[k!,k+"."+data].map((chave,i)=>{
          const valor=valores[chave];
          return <form key={chave+String(valor)} className="mt-2 flex flex-wrap items-center gap-2"
            onSubmit={e=>{e.preventDefault();void gravar(chave,Number(new FormData(e.currentTarget).get("q")));}}>
            <label>{i?data.split("-").reverse().join("/"):"Padrão"} <input className="w-24 rounded border bg-background p-1" name="q" type="number" min="0" max="10000" step="1" required defaultValue={typeof valor==="number"?valor:""} placeholder={i?"Padrão":"Definir"}/></label>
            <button className="rounded border px-2 py-1">Salvar</button>
            {i===1 && typeof valor==="number" && <button type="button" onClick={()=>void gravar(chave,"padrao")}>Usar padrão</button>}
          </form>;
        })}
      </fieldset>)}
    <p role="status">{aviso}</p>
  </details>;
}
