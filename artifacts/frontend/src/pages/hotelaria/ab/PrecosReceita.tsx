import { precoKg, pesoCatalogo, numeroBR } from "./preco-kg";
import { useEffect, useState } from "react";
import { listarInsumos, type AbAuth, type FichaTecnica, type FichaInsumo, type InsumoCatalogo } from "@/lib/ab/client";
import { abFetch, formatarMoeda, mensagemApi } from "@/lib/ab/http";

const normal = (s:string) => s.trim().toLowerCase();
const familia: Record<string,string[]> = {
  g:["kg","quilo","quilos","g","gr","grama","gramas"],
  ml:["l","lt","litro","litros","ml"],
  un:["un","und","unid","unidade","unidades","fatia","fatias","porcao","porcoes","inteira"],
};

export function linhaPreco(i:FichaInsumo, catalogo:InsumoCatalogo[], entrada?:string, peso?:string) {
  const opcoes = catalogo.filter(s => i.insumoId ? s.id === i.insumoId : normal(s.nome) === normal(i.insumoNome));
  const produto = opcoes[0];
  const medida = i.unidadeBase === "g" ? "kg" : i.unidadeBase === "ml" ? "l" : "un";
  const unidade = produto?.unidade ?? medida;
  const u = normal(unidade).normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  const bloqueado = (!!i.insumoId && !produto) || opcoes.length > 1 || !familia[i.unidadeBase]?.includes(u);
  const escala = ["g","gr","grama","gramas","ml"].includes(u) ? 1000 : 1;
  const anterior = produto?.precoUnitario == null ? null : Number(produto.precoUnitario);
  const original = pesoCatalogo(produto);
  const kg = peso ?? original;
  const v = precoKg(unidade,kg,anterior,entrada);
  const {texto,preco} = v;
  const mudou = (peso != null && peso !== original) || (entrada != null && !(texto === "" && anterior == null) &&
    (!i.insumoId || anterior !== preco || v.erro));
  const erro = mudou && (!v.valido || !Number.isFinite(preco) || preco <= 0 || v.erro);
  const quantidade = Number(i.quantidadePorPorcao) * Number(i.fatorCorrecao ?? 1);
  const custo = bloqueado || erro || !(quantidade > 0) || (!i.insumoId && !mudou) || !Number.isFinite(preco)
    ? null : quantidade * preco * escala / (medida === "un" ? 1 : 1000);
  return { i, medida, kg, ref:v.ref, valido:v.valido, texto, bloqueado, mudou, erro, custo, escala,
    payload:{linha:i.id,produto:produto?.id ?? null,unidade,anterior,preco,...(v.ref ? {kgReferencia:v.kg,kgAnterior:original ? numeroBR(original) : null} : {})} };
}

// Mantém o cadastro original intacto ao corrigir uma ficha em outra unidade.
export function prepararPreco(i:FichaInsumo, lista:InsumoCatalogo[], entrada?:string, escolha?:string, peso?:string) {
  const base = linhaPreco(i,lista,entrada,peso);
  const opcoes: InsumoCatalogo[] = [];
  if (!base.bloqueado) return {...base,opcoes,aviso:"",pendente:false};
  const nome = i.insumoNome.trim();
  const alternativo = nome+" ("+base.medida+")";
  let ocupado = false;
  for (const p of lista) {
    const mesmo = normal(p.nome) === normal(nome);
    if (mesmo) ocupado = true;
    if ((mesmo || normal(p.nome) === normal(alternativo)) &&
        !linhaPreco({...i,insumoId:p.id},[p]).bloqueado) opcoes.push(p);
  }
  const alvo = escolha ? opcoes.find(p=>p.id===escolha) : opcoes.length===1 ? opcoes[0] : undefined;
  const pendente = !alvo && opcoes.length>0;
  const editavel = linhaPreco({...i,insumoId:alvo?.id ?? null},alvo?[alvo]:[],entrada,peso);
  const mudou = entrada != null && entrada.trim() !== "";
  const aviso = pendente ? "Escolha o cadastro correto." : alvo
    ? "Ao salvar, vincular a "+alvo.nome+" ("+alvo.unidade+")."
    : "Ao salvar, cadastrar "+(ocupado?alternativo:nome)+" em "+base.medida+".";
  return {...editavel,i,opcoes,pendente,aviso,mudou,
    custo:mudou && !pendente ? editavel.custo : null,
    payload:{...editavel.payload,reparar:{anteriorId:i.insumoId ?? null,nome}}};
}

export function PrecosReceita({auth,ficha,porcoes,salvo,ocupado,setOcupado,cancelar}:{
  auth:AbAuth; ficha:FichaTecnica; porcoes:number|null; salvo:()=>void;
  ocupado:boolean; setOcupado:(v:boolean)=>void; cancelar:()=>void;
}) {
  const [lista,setLista] = useState<InsumoCatalogo[]|null>(null);
  const [valores,setValores] = useState<Record<string,string>>({});
  const [pesos,setPesos] = useState<Record<string,string>>({});
  const [escolhas,escolher] = useState<Record<string,string>>({});
  const [erro,setErro] = useState("");
  const [confirmado,confirmar] = useState(false);
  useEffect(() => {
    let ativo = true;
    void listarInsumos(auth).then(r => {if (ativo) setLista(r);}).catch(e => {if (ativo) setErro(mensagemApi(e));});
    return () => {ativo=false;};
  },[auth]);
  const linhas = ficha.insumos.map(i => prepararPreco(i,lista ?? [],valores[i.id],escolhas[i.id],pesos[i.id]));
  const alteradas = linhas.filter(l => l.mudou && !l.bloqueado);
  const parcial = linhas.some(l => l.custo == null);
  const total = linhas.reduce((s,l) => s + (l.custo ?? 0),0);
  const mostrar = (n:number|null) => n != null && linhas.some(l=>l.custo != null)
    ? formatarMoeda(total*n) + (parcial ? " · parcial" : "") : "Não apurado";
  const pode = !!lista && confirmado && !ocupado && alteradas.length > 0 && !alteradas.some(l => l.erro || l.pendente);
  async function salvar() {
    if (!pode) return;
    setOcupado(true);
    setErro("");
    try {
      await abFetch(auth,"/fichas-tecnicas/"+encodeURIComponent(ficha.id)+"/precos",{
        method:"PUT",body:JSON.stringify({confirmarCatalogo:true,itens:alteradas.map(l => l.payload)}),
      });
      salvo();
    } catch(e) {setErro(mensagemApi(e)); setOcupado(false);}
  }
  return <section className="space-y-3 text-sm">
    {!lista && !erro && <p>Carregando preços…</p>}
    {lista && <>
      {linhas.map(l => <div key={l.i.id} className="grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-2 border-b pb-2">
        <div><strong>{l.i.insumoNome}</strong>
          <p>{l.custo == null || porcoes == null ? "—" : formatarMoeda(l.custo*porcoes) + " no serviço"}</p>
          {!l.i.insumoId && !l.aviso && !l.bloqueado && <small>{l.payload.produto ? "Vincular ao catálogo ao informar o preço" : "Cadastrar ao informar o preço"}</small>}
          {l.aviso && <small className="block text-amber-800 dark:text-amber-300">{l.aviso} O estoque seguirá o novo vínculo desta ficha.</small>}
          {l.opcoes.length>1 && <select className="w-full max-w-full rounded border bg-background p-1" aria-label={"Cadastro de "+l.i.insumoNome}
            disabled={ocupado} value={escolhas[l.i.id] ?? ""} onChange={e=>{
              escolher({...escolhas,[l.i.id]:e.target.value});
              const v={...valores}, p={...pesos}; delete v[l.i.id]; delete p[l.i.id];
              setValores(v); setPesos(p); confirmar(false);
            }}>
            <option value="">Escolher cadastro</option>
            {l.opcoes.map(p=><option key={p.id} value={p.id}>{p.nome} · {p.codigo || p.id.slice(-6)} · {p.unidade}</option>)}
          </select>}
        </div>
        {l.bloqueado ? <span>Unidade da ficha inválida.</span> :
          <div>
          {l.ref && <label>Kg por {l.ref}<input className="block w-full rounded border bg-background p-2"
            aria-label={"Kg por "+l.ref+" de "+l.i.insumoNome} inputMode="decimal" disabled={ocupado || l.pendente}
            value={l.kg} onChange={e=>{setPesos({...pesos,[l.i.id]:e.target.value}); confirmar(false);}}/></label>}
          <label>R$ / kg<input className="block w-full rounded border bg-background p-2" inputMode="decimal"
            aria-label={"Preço de "+l.i.insumoNome+" por kg"} placeholder={l.valido?"Sem preço":"Falta peso"} disabled={ocupado || l.pendente || !l.valido}
            value={l.texto} onChange={e=>{setValores({...valores,[l.i.id]:e.target.value}); confirmar(false);}}/>
            {l.erro && <small role="alert">Confira o peso e o preço por kg. A conversão deve preservar o valor do catálogo.</small>}
          </label></div>}
      </div>)}
      <div aria-live="polite" className="rounded bg-muted p-3">
        {parcial && <p className="mb-1 text-sm font-medium">Custo parcial. Confira {linhas.filter(l => l.custo == null).map(l => l.i.insumoNome).join(", ")}.</p>}
        Por porção · {mostrar(1)}<br/>{Number(ficha.rendimentoPorcoes)>1 && <>Receita · {mostrar(Number(ficha.rendimentoPorcoes))}<br/></>}
        <strong>Serviço · {mostrar(porcoes)}</strong>
      </div>
      <label className="block"><input type="checkbox" checked={confirmado} disabled={ocupado}
        onChange={e=>confirmar(e.target.checked)}/> Atualizar o catálogo e os demais pratos que usam estes insumos</label>
    </>}
    {alteradas.some(l=>l.aviso) && <p>Confira os novos vínculos antes de confirmar.</p>}
    {erro && <p role="alert">{erro}</p>}
    <div className="flex justify-end gap-3">
      <button type="button" disabled={ocupado} onClick={cancelar}>Cancelar</button>
      <button type="button" className="rounded bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
        disabled={!pode} onClick={salvar}>{ocupado ? "Salvando…" : "Salvar custos"}</button>
    </div>
  </section>;
}
