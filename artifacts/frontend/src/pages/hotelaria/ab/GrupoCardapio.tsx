import { useState } from "react";
import { botaoClass, botaoPrimarioClass, inputClass } from "@/components/ab/AbPage";

export function nomeGrupo(nome:string) {
  return nome.replace(/\s*[·•]\s*(comprad[oa]s?|produ[cç][aã]o pr[oó]pria)\s*$/i,"").trim() || nome.trim();
}
export function chaveGrupo(secao:string,nome:string) {
  return secao+"|"+nome.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();
}
type Item = {id:string; item:string; versao:string};
export function GrupoCardapio({nome,itens,opcoes,fechar,salvar,ocupado,erro}:{
  nome:string; itens:Item[]; opcoes:string[]; fechar:()=>void; ocupado:boolean; erro:string|null;
  salvar:(nome:string|null,itens:Item[])=>void;
}) {
  const [destino,setDestino]=useState(nome);
  const [ids,marcar]=useState(()=>itens.map(i=>i.id));
  const selecionados=itens.filter(i=>ids.includes(i.id));
  const vazio=!selecionados.length;
  const juntar=opcoes.find(o=>chaveGrupo("",o)===chaveGrupo("",destino));
  return <fieldset disabled={ocupado} className="space-y-3 border-t p-3 text-sm">
    <legend className="font-semibold">Editar grupo · {nome}</legend>
    <p>Afeta os itens marcados no modelo semanal, inclusive nas próximas datas que usam esses itens. Receitas e custos permanecem iguais.</p>
    <label className="block">Nome do grupo<input className={inputClass} maxLength={120} value={destino}
      onChange={e=>setDestino(e.target.value)}/></label>
    {opcoes.length>0 && <label className="block">Ou mover para outro grupo<select className={inputClass}
      value={juntar??""} onChange={e=>setDestino(e.target.value)}>
      <option value="">Escolher grupo</option>{opcoes.map(o=><option key={o}>{o}</option>)}
    </select></label>}
    <label className="block"><input type="checkbox" checked={ids.length===itens.length}
      onChange={e=>marcar(e.target.checked?itens.map(i=>i.id):[])}/> Todos os itens ({itens.length})</label>
    <div className="max-h-56 space-y-1 overflow-y-auto">{itens.map(i=><label key={i.id} className="block">
      <input type="checkbox" checked={ids.includes(i.id)} onChange={e=>marcar(e.target.checked?[...ids,i.id]:ids.filter(id=>id!==i.id))}/> {i.item}
    </label>)}</div>
    {erro && <p role="alert">{erro}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={botaoPrimarioClass} disabled={vazio || !destino.trim() || destino.trim()===nome}
        onClick={()=>salvar(juntar??destino.trim(),selecionados)}>
        {ocupado?"Salvando…":juntar?"Mover para "+juntar:ids.length===itens.length?"Renomear grupo":"Criar grupo com a seleção"}</button>
      <button type="button" className={botaoClass} disabled={vazio} onClick={()=>salvar(null,selecionados)}>Restaurar grupo original</button>
      <button type="button" className={botaoClass} onClick={fechar}>Cancelar</button>
    </div>
  </fieldset>;
}
