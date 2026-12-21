import { useState } from "react";
import { listarFichas, listarInsumos, type AbAuth, type FichaTecnica } from "@/lib/ab/client";
import { formatarMoeda } from "@/lib/ab/http";

export function ReceitaAberta({auth,id,nome}:{auth:AbAuth; id:string; nome:string}) {
  const [dados,setDados]=useState<{ficha:FichaTecnica; custo:number|null}>();
  const [erro,setErro]=useState("");
  async function carregar() {
    setErro("");
    try {
      const [fichas,insumos]=await Promise.all([listarFichas(auth),listarInsumos(auth)]);
      const ficha=fichas.find(f=>f.id===id);
      if(!ficha) throw Error();
      const precos=new Map(insumos.map(i=>[i.id,i]));
      let custo=0;
      for(const item of ficha.insumos){
        const i=precos.get(item.insumoId??"");
        if(!i || i.unidade!==item.unidadeBase || !(Number(i.precoUnitario)>0)){ custo=NaN; break; }
        custo+=Number(i.precoUnitario)*Number(item.quantidadePorPorcao)*Number(item.fatorCorrecao);
      }
      setDados({ficha,custo:ficha.insumos.length && Number.isFinite(custo)?custo:null});
    }catch{setErro("Não foi possível carregar a receita. Feche e abra para tentar novamente.");}
  }
  return <details className="min-w-0 text-sm" onToggle={e=>{if(e.currentTarget.open && !dados) void carregar();}}>
    <summary className="cursor-pointer font-medium text-primary">{nome}</summary>
    {!dados ? <p>{erro||"Carregando…"}</p> : <div className="my-2 rounded-lg border bg-muted/30 p-3 text-xs">
      <strong>Insumos por porção</strong>
      <ul>{dados.ficha.insumos.map(i=><li key={i.id}>{i.insumoNome} · {Number(i.quantidadePorPorcao)} {i.unidadeBase} {Number(i.fatorCorrecao)!==1 && "× "+Number(i.fatorCorrecao)}</li>)}</ul>
      <p className="my-2">{dados.custo===null?"Custo pendente de cadastro ou preço":formatarMoeda(dados.custo)+" por porção · "+formatarMoeda(dados.custo*Number(dados.ficha.rendimentoPorcoes))+" para "+Number(dados.ficha.rendimentoPorcoes)+" porções"}</p>
      <strong>Modo de preparo</strong><p className="whitespace-pre-wrap">{dados.ficha.modoPreparo||"Ainda não informado"}</p>
    </div>}
  </details>;
}
