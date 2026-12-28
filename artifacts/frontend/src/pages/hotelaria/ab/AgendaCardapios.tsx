import {useEffect,useRef,useState} from "react";
import {Plus,Pencil,ChevronRight,ArrowLeft,Copy} from "lucide-react";
import {Dialog,DialogContent,DialogTitle,DialogDescription} from "@/components/ui/dialog";
import {listarCardapios,listarFichas,listarInsumos,type AbAuth,type CardapioServico,type FichaTecnica,type InsumoCatalogo} from "@/lib/ab/client";
import {abFetch,mensagemApi} from "@/lib/ab/http";
import {vazio,importar,copia,porcao,custo,parcial,renomear,daFicha,totais,chave,normal,peso,precoKg,
  type ServicoDia,type Registro,type EventoDia,type Parte,type PratoDia} from "./agenda-dia";
import "./agenda-dia.css";

type Props={auth:AbAuth;data:string;servicos:ServicoDia[];selecionar:(d:string)=>void;recarregar:()=>void};
const moeda=(x:number)=>x.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const fmt=(x:number)=>x.toLocaleString("pt-BR",{maximumFractionDigits:4});
const dia=(d:string)=>d.split("-").reverse().join("/");
type Editavel=Omit<Parte,"gramas"|"preco">&{gramas:string|number;preco:string|number|null};
const parte=():Editavel=>({id:null,nome:"",gramas:0,preco:null});
const consulta=(auth:AbAuth,data:string)=>listarCardapios(auth,{data,incluirInativos:true}) as Promise<Registro[]>;
function evento(c:Registro):EventoDia{
  return {...structuredClone(c.agendaDia!),id:c.id,atualizado:c.updatedAt,data:c.data,servico:c.servico,ativo:c.ativo};
}
function novo(data:string,s:ServicoDia):EventoDia{
  return {data,servico:s.chave as CardapioServico,evento:s.rotulo,hora:s.horario?.slice(0,5)??"",base:s.base,ativo:false,menu:vazio(s.rotulo),alternativas:[]};
}
function valor(v:FormDataEntryValue|null,obrigatorio=true){
  const t=String(v??"").trim();
  if(!t&&!obrigatorio)return 0;
  if(!/^(?:\d+|\d*[.,]\d+)$/.test(t))throw Error("Confira os campos numéricos.");
  return Number(t.replace(",","."));
}
const dec=(v:number|null)=>v==null?"":String(v).replace(".",",");
function conferir(a:Parte[]){
  if(!a.length||a.some(i=>!i.nome||!(i.gramas>0)||Math.abs(i.gramas*10000-Math.round(i.gramas*10000))>0.00001))throw Error("Informe insumo e gramas por porção com até quatro casas decimais.");
  if(new Set(a.map(i=>normal(i.nome))).size!==a.length)throw Error("Junte as quantidades do insumo repetido.");
}
export default function AgendaCardapios({auth,data,servicos,selecionar,recarregar}:Props){
  const [lista,setLista]=useState<Registro[]>([]),[cat,setCat]=useState<InsumoCatalogo[]>([]),[fichas,setFichas]=useState<FichaTecnica[]>([]);
  const [disponivel,liberar]=useState(false);
  const [falhou,setFalhou]=useState(false);
  const [carrega,loading]=useState(true),[busy,wait]=useState(false),[rev,reload]=useState(0);
  const lock=useRef(false);
  const [erro,fail]=useState(""),[aviso,info]=useState(""),[aba,tab]=useState(0);
  const [ed,set]=useState<EventoDia|null>(null),[dirty,alterou]=useState(false);
  const [painel,mostrar]=useState(""),[idx,index]=useState(-1),[grupo,origem]=useState("");
  const [partes,linhas]=useState<Editavel[]>([]),[busca,buscar]=useState(""),[escolha,ficha]=useState<PratoDia|null>(null);
  const [alvo,selecionado]=useState<Parte|null>(null);
  useEffect(()=>{
    let ok=true;loading(true);setFalhou(false);fail("");
    void (async()=>{
      const status=await abFetch<{disponivel:boolean}>(auth,"/agenda-dia")
        .catch(e=>{ if(e?.status===404)return {disponivel:false}; throw e; });
      if(!ok)return;
      liberar(status.disponivel===true);
      if(!status.disponivel)return;
      const [ls,fs,cs]=await Promise.all([consulta(auth,data),listarFichas(auth),listarInsumos(auth)]);
      if(!ok)return;
      setLista(ls.filter(c=>c.status!=="cancelado"));setFichas(fs.filter(f=>f.ativo&&(f as FichaTecnica&{categoria?:string}).categoria!=="agenda_dia"));setCat(cs.filter(c=>peso(c.unidade)));
    })().catch(e=>{if(ok){setFalhou(true);fail(mensagemApi(e))}}).finally(()=>{if(ok)loading(false)});
    return ()=>{ok=false};
  },[auth,data,rev]);
  useEffect(()=>{
    if(!dirty&&!busy)return;
    const sair=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=""};
    window.addEventListener("beforeunload",sair);return ()=>window.removeEventListener("beforeunload",sair);
  },[dirty,busy]);
  const registros=lista.filter(c=>c.agendaDia).map(evento);
  const legados=lista.filter(c=>!c.agendaDia&&(c.ativo||c.status==="rascunho"));
  function assumir(c:Registro){
    try{
      const s=servicos.find(o=>o.chave===c.servico);
      if(c.modeloId||c.status!=="rascunho")throw Error("Este cardápio usa um modelo ou está protegido. Use o editor de origem abaixo ou copie as fichas em Novo cardápio.");
      const menu=importar(c,fichas,cat);
      abrir({...novo(data,s??{chave:c.servico,rotulo:c.nome,base:0}),ativo:c.ativo,menu,id:c.id,atualizado:c.updatedAt});
    }catch(e){fail(mensagemApi(e))}
  }
  const padrao=servicos.filter(s=>!registros.some(e=>e.servico===s.chave)).map(s=>novo(data,s));
  const eventos=[...padrao,...registros].sort((a,b)=>a.hora.localeCompare(b.hora));
  const ativos=registros.filter(e=>e.ativo);
  const base=ativos.reduce((s,e)=>s+custo(e),0);
  function abrir(e:EventoDia,editar=false){
    set(structuredClone(e));alterou(false);fail("");info("");tab(0);mostrar(editar?"Evento":"");
  }
  function sair(){
    if(lock.current||dirty&&!window.confirm("Descartar as alterações ainda não salvas?"))return;
    set(null);mostrar("");fail("");alterou(false);
  }
  function aplicar(e:EventoDia){set(e);alterou(true);mostrar("");fail("")}
  function prato(i:number,p?:PratoDia,add=false){
    const atual=p??ed!.menu.pratos[i];
    index(i);ficha(atual??null);linhas([...(atual?.insumos??[]),...(!atual||add?[parte()]:[])]);mostrar("Prato");fail("");
  }
  async function gravar(eventos:EventoDia[],arquivar=false){
    if(lock.current)return;
    lock.current=true;wait(true);fail("");
    try{
      await abFetch(auth,"/agenda-dia",{method:"POST",body:JSON.stringify({eventos:eventos.map(e=>({...e,arquivar}))})});
      const d=eventos[0]!.data;
      set(null);mostrar("");alterou(false);info(arquivar?"Evento arquivado.":eventos[0]!.ativo?"Cardápio em uso nesta data.":"Rascunho salvo.");
      reload(x=>x+1);if(d!==data)selecionar(d);else recarregar();
    }catch(e){fail(mensagemApi(e))}finally{lock.current=false;wait(false)}
  }
  function salvar(ativo:boolean){
    if(!ed)return;
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(ed.hora)||!ed.evento||!ed.menu.nome){mostrar("Evento");return}
    if(ativo&&(!ed.menu.pratos.length||!ed.base)){fail("Informe o público e adicione pelo menos um prato.");return}
    if(ed.id&&legados.some(c=>c.id===ed.id)&&!confirm("Ao salvar, esta data passará a usar fichas independentes e os percentuais efetivos de cada prato. O original do catálogo será mantido. Continuar?"))return;
    if(!ativo&&ed.ativo&&!window.confirm("Voltar ao rascunho retira este cardápio da operação. Continuar?"))return;
    if(ativo&&ed.menu.pratos.some(p=>p.insumos.some(i=>!i.id))&&!confirm("Existem insumos sem vínculo com o estoque. Eles precisam de conferência antes das compras. Continuar?"))return;
    if(ativo&&!window.confirm("Usar "+ed.menu.nome+" em "+dia(ed.data)+" às "+ed.hora+"? Confira as quantidades antes de confirmar."))return;
    void gravar([{...ed,ativo}]);
  }
  async function enviar(form:HTMLFormElement){
    const fd=new FormData(form),txt=(k:string)=>String(fd.get(k)??"").trim();
    try{
      fail("");
      if(painel==="Copiar dia"){
        const de=txt("de");
        if(de===data)throw Error("Selecione outra data.");
        lock.current=true;wait(true);
        let ls:Registro[];
        try{ls=await consulta(auth,de)}finally{lock.current=false;wait(false)}
        const itens=ls.filter(c=>c.agendaDia&&c.status!=="cancelado").map(c=>copia(evento(c),data));
        if(!itens.length)throw Error("Nenhum evento salvo na agenda dessa data.");
        if(itens.some(a=>registros.some(b=>a.hora===b.hora&&normal(a.evento)===normal(b.evento))))throw Error("Já existe um evento com mesmo horário e nome. Nenhum evento copiado.");
        if(window.confirm("Copiar "+itens.length+" evento(s) como rascunho para "+dia(data)+"?"))await gravar(itens);
        return;
      }
      const e=structuredClone(ed!),m=e.menu;
      if(painel==="Evento"){
        if(!txt("evento")||!txt("nome"))throw Error("Preencha os nomes.");
        e.evento=txt("evento");e.hora=txt("hora");e.data=txt("data");e.base=valor(fd.get("base"),false);if(e.base>100000)throw Error("Confira a previsão.");m.nome=txt("nome");
      }else if(painel==="Grupo"){
        renomear(m,grupo,txt("nome"));
      }else if(painel==="Novo cardápio"){
        if(!txt("nome"))throw Error("Informe um nome.");
        const src=txt("copiar");
        const modelo=src==="atual"?structuredClone(m):src?importar(lista[Number(src)]!,fichas,cat):vazio();
        if(m.nome&&(m.pratos.length||e.id))e.alternativas.push(m);
        e.menu={...modelo,nome:txt("nome")};tab(0);
      }else if(painel==="Prato"){
        const insumos=partes.map((a,k)=>{
          const nome=txt("n"+k),c=cat.find(x=>x.id===a.id&&normal(x.nome)===normal(nome));
          return {nome:c?.nome??nome,id:c?.id??null,gramas:valor(fd.get("g"+k)),preco:txt("p"+k)?valor(fd.get("p"+k)):null};
        });
        conferir(insumos);
        const percentual=valor(fd.get("percentual"));
        if(!txt("nome")||percentual<=0||percentual>2000||!Number.isInteger(percentual*10))throw Error("Confira o nome e o percentual, com até uma casa decimal.");
        m.pratos[idx<0?m.pratos.length:idx]={nome:txt("nome"),grupo:txt("grupo"),percentual,insumos,preparo:txt("preparo")};
      }else if(painel==="Insumo"&&alvo){
        const nome=txt("nome");
        for(const p of m.pratos){
          for(const a of p.insumos)if(chave(a)===chave(alvo)){
            if(nome!==a.nome)a.id=null;
            a.nome=nome;a.preco=txt("preco")?valor(fd.get("preco")):null;
          }
          conferir(p.insumos);
        }
      }
      aplicar(e);
    }catch(e){fail(e instanceof Error?e.message:"Confira os campos.")}
  }
  const m=ed?.menu;
  const mensagem=erro?<p role="alert" className="aj-erro">{erro}</p>:null;
  if(carrega)return <p role="status">Carregando cardápios do dia…</p>;
  const input=(label:string,name:string,v:string,type="text",required=true)=><label>{label}<input name={name} defaultValue={v} type={type==="decimal"?"text":type} inputMode={type==="decimal"?"decimal":undefined} required={required} maxLength={120}/></label>;
  if(falhou)return <div>{mensagem}<button onClick={()=>reload(x=>x+1)}>Tentar novamente</button></div>;
  if(!disponivel)return <p role="status" className="rounded-lg border p-3">Agenda em atualização. Abra “Modelos semanais, serviços configurados e previsões” abaixo para continuar.</p>;
  const adicionar=(i:number)=>{const p=m!.pratos[i]!;prato(i,p,true)};
  const opcoes=<>{lista.map((c,i)=><option key={c.id} value={i}>{c.nome} · {c.servico}</option>)}</>;
  return <div className="aj-dia">
    <div className="aj-top"><div className="aj-row"><div><small>RESTAURANTE · {dia(data)}</small><h2>Cardápios do dia</h2></div>
      <button onClick={()=>abrir(novo(data,{chave:"evento",rotulo:"",base:0}),true)}><Plus size={16}/>Novo evento</button></div>
      <div className="aj-row"><span>{ativos.length} em uso · {eventos.length} horários</span><strong>{ativos.length?moeda(base):"—"} {ativos.some(parcial)?"· parcial":""}</strong></div>
    </div>
    {aviso&&<p role="status">{aviso}</p>}
    {!ed&&!painel&&erro&&<>{mensagem}<button onClick={()=>reload(x=>x+1)}>Tentar novamente</button></>}
    <div className="aj-grid">{eventos.map(e=><div className="aj-event" key={e.id??e.servico}>
      <button onClick={()=>abrir(e)}><b>{e.hora||"—"}</b><span>{e.evento}<small>{e.id?e.menu.nome:"Montar cardápio"} · {e.base?fmt(e.base)+" equiv.":"Sem previsão"}</small>
      {e.id&&<small>{e.ativo?"Em uso":"Rascunho"} · {e.menu.pratos.length} pratos · {e.base&&e.menu.pratos.length?moeda(custo(e)):"—"} {parcial(e)?"· parcial":""}</small>}</span></button>
      <button aria-label={"Editar "+e.evento} onClick={()=>abrir(e,true)}><Pencil size={17}/></button></div>)}</div>
    {legados.length>0&&<div><h3 className="mt-3 font-semibold">Cardápios já cadastrados</h3>
      {legados.map(c=><button className="aj-item" key={c.id} onClick={()=>assumir(c)}>{c.nome} · {servicos.find(s=>s.chave===c.servico)?.rotulo??c.servico} <ChevronRight size={16}/></button>)}</div>}
    <button onClick={()=>mostrar("Copiar dia")}><Copy size={16}/> Copiar programação de outra data</button>
    <small>Total dos eventos em uso nesta agenda. Os modelos semanais ficam na seção abaixo.</small>
    <Dialog open={!!ed||!!painel} onOpenChange={v=>{if(!v&&!busy){if(painel&&ed&&ed.evento){mostrar("");fail("")}else sair()}}}>
    <DialogContent className="aj-dia aj-sheet sm:max-w-xl" onInteractOutside={e=>e.preventDefault()}>
    <DialogTitle>{painel||ed?.evento}</DialogTitle>
    <DialogDescription>{painel==="Copiar dia"?"Os eventos serão copiados como rascunhos.":ed?dia(ed.data)+" · "+(ed.hora||"Defina o horário")+" · "+fmt(ed.base)+" adultos equivalentes":""}</DialogDescription>
    <fieldset disabled={busy} className="min-w-0">
    {painel&&<button type="button" onClick={()=>{if(ed?.evento){mostrar("");fail("")}else sair()}}><ArrowLeft size={16}/> Voltar</button>}
    {painel==="Escolher prato"?<>
      <button className="aj-primary" onClick={()=>prato(-1)}>＋ Criar prato</button>
      <input aria-label="Buscar ficha" placeholder="Buscar ficha técnica" value={busca} onChange={e=>buscar(e.target.value)}/>
      {fichas.filter(f=>normal(f.nome).includes(normal(busca))).map(f=><button className="aj-item" key={f.id} onClick={()=>{try{prato(-1,daFicha(f,m!.grupos[0]!,cat))}catch(e){fail((e as Error).message)}}}>{f.nome}<ChevronRight size={16}/></button>)}
    </>:painel==="Escolher prato para o insumo"?m?.pratos.map((p,i)=><button className="aj-item" key={i} onClick={()=>adicionar(i)}>{p.nome}<Plus size={16}/></button>):painel?<form key={painel} onSubmit={ev=>{ev.preventDefault();void enviar(ev.currentTarget)}}>
      {painel==="Copiar dia"&&input("Copiar de","de","","date")}
      {painel==="Evento"&&ed&&<>
        {input("Nome do evento","evento",ed.evento)}
        <div className="aj-row">{input("Data","data",ed.data,"date")}{input("Horário","hora",ed.hora,"time")}</div>
        {input("Adultos equivalentes","base",dec(ed.base),"decimal",false)}
        {input("Nome do cardápio","nome",ed.menu.nome)}
        {ed.id&&registros.some(r=>r.id===ed.id)&&<button type="button" className="aj-remove" onClick={()=>{if(confirm("Arquivar o evento e retirar o cardápio desta data?"))void gravar([{...ed,ativo:false}],true)}}>Arquivar evento</button>}
      </>}
      {painel==="Novo cardápio"&&<>{input("Nome do cardápio","nome","")}<label>Começar com<select name="copiar"><option value="">Cardápio vazio</option><option value="atual">Cópia do atual</option>{opcoes}</select></label><small>O anterior fica em Trocar cardápio.</small></>}
      {painel==="Grupo"&&m&&<>{input("Nome do grupo","nome",grupo)}
        {grupo&&m.grupos.length>1&&!m.pratos.some(p=>p.grupo===grupo)&&<button type="button" className="aj-remove" onClick={()=>aplicar({...ed!,menu:{...m,grupos:m.grupos.filter(g=>g!==grupo)}})}>Excluir grupo vazio</button>}</>}
      {painel==="Prato"&&m&&<>
        {input("Nome do prato","nome",escolha?.nome??"")}
        <label>Grupo<select name="grupo" defaultValue={escolha?.grupo}>{m.grupos.map(g=><option key={g}>{g}</option>)}</select></label>
        {input("Porções por 100 pessoas (%)","percentual",dec(escolha?.percentual??100),"decimal")}
        <small>100% equivale a uma porção por pessoa. Informe o peso de compra por porção.</small>
        {partes.map((a,i)=><div className="aj-card" key={i}>
          <label>Insumo<input list="aj-cat" required maxLength={120} name={"n"+i} value={a.nome} onChange={ev=>{
            const nome=ev.target.value;const matches=cat.filter(c=>normal(c.nome)===normal(nome));const c=matches.length===1?matches[0]:undefined;
            linhas(partes.map((x,k)=>k===i?{...x,nome,id:c?.id??null,preco:c?precoKg(c):null}:x));
          }}/></label>
          {!a.id&&a.nome&&<small>Sem vínculo de estoque. Confira o nome no catálogo.</small>}
          <div className="aj-row"><label>g por porção<input required inputMode="decimal" name={"g"+i} value={String(a.gramas||"")} onChange={ev=>linhas(partes.map((x,k)=>k===i?{...x,gramas:ev.target.value}:x))}/></label>
          <label>Preço (R$/kg)<input name={"p"+i} inputMode="decimal" value={a.preco??""} onChange={ev=>linhas(partes.map((x,k)=>k===i?{...x,preco:ev.target.value}:x))}/></label></div>
          <button type="button" className="aj-remove" onClick={()=>linhas(partes.filter((_,k)=>i!==k))}>Retirar insumo</button>
        </div>)}
        <datalist id="aj-cat">{cat.map(c=><option key={c.id} value={c.nome}/>)}</datalist>
        <button type="button" onClick={()=>linhas([...partes,parte()])}>＋ Adicionar insumo</button>
        <label>Modo de preparo<textarea maxLength={5000} name="preparo" defaultValue={escolha?.preparo}/></label>
        {idx>=0&&<button type="button" className="aj-remove" onClick={()=>{if(confirm("Retirar este prato?"))aplicar({...ed!,menu:{...m,pratos:m.pratos.filter((_,k)=>k!==idx)}})}}>Retirar prato</button>}
      </>}
      {painel==="Insumo"&&alvo&&m&&<>{input("Insumo","nome",alvo.nome)}{input("Preço por kg (R$)","preco",dec(alvo.preco),"decimal",false)}
        <small>Altera apenas os pratos deste cardápio com o mesmo preço. Renomear desvincula do catálogo.</small>
        {m.pratos.map((p,i)=>p.insumos.some(a=>chave(a)===chave(alvo))&&<button type="button" className="aj-item" key={i} onClick={()=>prato(i)}>Editar quantidades · {p.nome}</button>)}</>}
      <button className="aj-primary" type="submit">{painel==="Copiar dia"?"Copiar como rascunho":"Aplicar alterações"}</button>
    </form>:ed&&m&&<>
      <div className="aj-top"><div className="aj-row"><button onClick={()=>mostrar("Evento")}>{m.nome} <Pencil size={16}/></button><button onClick={()=>mostrar("Novo cardápio")}>＋ Novo cardápio</button></div>
      <button onClick={()=>mostrar("Evento")}>Editar evento e público</button></div>
      {m&&ed.alternativas.length>0&&<label>Trocar cardápio<select value="" onChange={ev=>{
        if(!ev.target.value)return;const a=[...ed.alternativas];const i=Number(ev.target.value);const menu=a[i]!;a[i]=m;aplicar({...ed,menu,alternativas:a});
      }}><option value="">{m.nome}</option>{ed.alternativas.map((o,i)=><option key={i} value={i}>{o.nome}</option>)}</select></label>}
      <div className="aj-card aj-row"><div><small>Por pessoa</small><b>{ed.base&&m.pratos.length?moeda(custo(ed)/ed.base):"—"}</b></div><div><small>{parcial(ed)?"Parcial":"Total estimado"}</small><b>{ed.base&&m.pratos.length?moeda(custo(ed)):"—"}</b></div></div>
      <nav>{["Pratos","Insumos","Custos"].map((v,i)=><button key={v} aria-pressed={aba===i} onClick={()=>tab(i)}>{v}</button>)}</nav>
      {!ed.base&&<small>Informe o público para calcular a produção.</small>}
      {m.pratos.some(p=>p.insumos.some(a=>a.preco==null))&&<small>Preço pendente. Total parcial.</small>}
      {aba===0?<><div className="aj-row"><button className="aj-primary" onClick={()=>{buscar("");mostrar("Escolher prato")}}>＋ Adicionar prato</button><button onClick={()=>{origem("");mostrar("Grupo")}}>＋ Novo grupo</button></div>
        {m.grupos.map(g=><div key={g}><button onClick={()=>{origem(g);mostrar("Grupo")}}>{g} <Pencil size={15}/></button>
          {m.pratos.map((p,i)=>p.grupo===g&&<button key={i} className="aj-item" onClick={()=>prato(i)}><span>{p.nome}<small>{fmt(p.insumos.reduce((v,a)=>v+a.gramas,0))} g por porção · {fmt(ed.base*p.percentual/100)} porções</small></span>{moeda(porcao(p)*ed.base*p.percentual/100)}<ChevronRight size={16}/></button>)}</div>)}
      </>:aba===1?<><button onClick={()=>{if(!m.pratos.length){tab(0);mostrar("Escolher prato")}else mostrar("Escolher prato para o insumo")}}>＋ Adicionar insumo</button>
        {totais(ed).map(a=><button key={chave(a)} className="aj-item" onClick={()=>{selecionado(a);mostrar("Insumo")}}><span>{a.nome}<small>{fmt(a.gramas/1000)} kg</small></span>{a.preco==null?"Definir preço":moeda(a.preco)+"/kg"}<Pencil size={16}/></button>)}</>:
        m.pratos.map((p,i)=><button className="aj-item" key={i} onClick={()=>prato(i)}><span>{p.nome}<small>{moeda(porcao(p))} por porção</small></span>{moeda(porcao(p)*ed.base*p.percentual/100)}</button>)}
      <small>{dirty?"Alterações ainda não gravadas":ed.ativo?"Em uso nesta data":"Rascunho"} · Os preços são exclusivos do cardápio.</small>
      <div className="aj-row aj-actions"><button onClick={()=>salvar(false)}>Salvar rascunho</button><button className="aj-primary" onClick={()=>salvar(true)}>Usar nesta data</button></div>
    </>}
    {mensagem}
    </fieldset></DialogContent></Dialog>
  </div>;
}
