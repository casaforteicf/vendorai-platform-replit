import {useState,useEffect} from "react";
import {mensagemDoErro,type AbAuth} from "@/lib/ab/client";
import {abFetch} from "@/lib/ab/http";
import {lerPlanilha,semana,unidades,numero,preparo,normal,referenciaAJ,lerTabela,type Item,type Plano,type Grupo,type Preparo} from "./programacao-modelo";

type Necessidade={insumoId:string;insumoNome:string;necessario:number;retirado?:number;pendente?:number;disponivel:number;comprar:number;unidade:string};
type Resposta={plano:Plano;pax:number|null;quantidades:(number|null)[];itens:{tipo:string;item:string;fator:string|null;unidade:string|null}[]};
function Dias({valor,editar}:{valor:number[];editar:(d:number[])=>void}){
 return <div className="flex flex-wrap gap-1">{semana.map((s,i)=>
  <button key={s} type="button" aria-pressed={valor.includes(i+1)}
    className="rounded border px-2 py-1 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
    onClick={()=>editar(valor.includes(i+1)?valor.filter(d=>d!==i+1):[...valor,i+1])}>{s}</button>)}</div>;
}
function aBase64(file:File){
 return new Promise<string>((resolve,reject)=>{
   const r=new FileReader();
   r.onerror=()=>reject(Error("Erro de leitura"));
   r.onload=()=>resolve(String(r.result).split(",")[1]??"");
   r.readAsDataURL(file);
 });
}
function ordenar<T>(lista:T[],i:number){
 const nova=lista.slice(); if(i>0)nova.splice(i-1,0,...nova.splice(i,1));return nova;
}
export function ProgramacaoMatriz({auth,matrizId,data,servico,atualizar,pendencia}:{pendencia?:(v:boolean)=>void;auth:AbAuth;matrizId:string;data:string;servico:string;atualizar:()=>void}){
 const url="/cardapios/matrizes/"+encodeURIComponent(matrizId)+"/programacao";
 const dia=new Date(data+"T12:00Z").getUTCDay()||7;
 const [leitura,ler]=useState<Resposta|null>(null);
 const [plano,definir]=useState<Plano>({revisao:0,grupos:[],preparos:[]});
 const [itens,listar]=useState<Item[]>([]);
 const [texto,escrever]=useState("");
 const [origem,fonte]=useState("Manual");
 const [avisos,alertas]=useState<string[]>([]);
 const [status,informar]=useState("");
 const [ocupado,esperar]=useState(false);
 const [vez,recarregar]=useState(0);
 const [confirmado,confirmar]=useState(false);
 const [consulta,consultar]=useState(data);
 const [serie,propagar]=useState(false);
 const [fim,terminar]=useState(data);
 const [selecionados,selecionar]=useState([dia]);
 const [analise,mostrarAnalise]=useState<string[]>([]);
 async function analisar(){
   esperar(true);mostrarAnalise([]);
   const filtro=new URLSearchParams({dataInicio:consulta,dataFim:consulta});
   const [vendi,cmv]=await Promise.allSettled([
     abFetch<{recomendacoes:{titulo:string;acao:string}[]}>(auth,"/recomendacoes"),
     abFetch<{cmv:{cmv:number};composicao:{desperdicio:{kg:number;custo:number}};pendencias:string[]}>(auth,"/financeiro/cmv?"+filtro)
   ]);
   const linhas:string[]=[];
   if(vendi.status==="fulfilled"){
     for(const r of vendi.value.recomendacoes??[])linhas.push(r.titulo+" · "+r.acao);
     if(!linhas.length)linhas.push("Sem recomendações gerais no momento.");
   }else linhas.push("Recomendações indisponíveis.");
   if(cmv.status==="fulfilled"){
     const v=cmv.value;
     const reais=(n:number)=>n.toLocaleString("pt-BR",{currency:"BRL",style:"currency"});
     linhas.push("CMV do hotel no dia: "+reais(v.cmv.cmv),"Desperdício: "+v.composicao.desperdicio.kg+" kg · "+reais(v.composicao.desperdicio.custo),...v.pendencias);
   }else linhas.push("CMV indisponível para a data.");
   mostrarAnalise(linhas);esperar(false);
 }
 const [compras,mostrarCompras]=useState<string[]>([]);
 const [insumos,carregarInsumos]=useState<Necessidade[]>([]);
 const [pedidos,registrar]=useState<Record<string,string>>({});
 async function requisitar(i:Necessidade,setor:string,q:number){
   const id=consulta+servico+i.insumoId;
   if(!setor.trim()||q<=0||q>i.necessario-(i.retirado??0)||pedidos[id]==="ok")return;
   const chavePedido=pedidos[id]||crypto.randomUUID();
   registrar(v=>({...v,[id]:chavePedido}));esperar(true);
   try{
     await abFetch(auth,"/requisicoes",{method:"POST",body:JSON.stringify({insumoId:i.insumoId,setor,quantidadeBase:q,dataServico:consulta,servicoDestino:servico,chavePedido})});
     registrar(v=>({...v,[id]:"ok"}));informar("Pedido registrado. A baixa só ocorre após a entrega.");
   }catch(e){informar(mensagemDoErro(e));}finally{esperar(false);}
 }
 async function gerar(){
   esperar(true);
   try{
     const r=await abFetch<{criados:number;ignoradas:string[]}>(auth,url.replace(/programacao$/,"gerar-periodo"),{
       method:"POST",body:JSON.stringify({dataInicio:consulta,dataFim:fim,diasSemana:selecionados,sobrescrever:false,atualizarSerie:serie})
     },{limiteMs:120000,mensagem:"Confira as datas geradas antes de repetir."});
     informar(r.criados+" cardápios gerados. "+r.ignoradas.join(" "));
     atualizar();
   }catch(e){informar(mensagemDoErro(e));}finally{esperar(false);}
 }
 async function necessidades(){
   esperar(true);mostrarCompras([]);carregarInsumos([]);
   try{
     const r=await abFetch<{avisos:string[];necessidades:Necessidade[]}>(auth,"/planejamento/necessidades-selecao",{
       method:"POST",body:JSON.stringify({ocorrencias:[{data:consulta,servico}]})
     });
     mostrarCompras(r.avisos);carregarInsumos(r.necessidades);
     informar(r.necessidades.length+" insumos no planejamento salvo.");
   }catch(e){informar(mensagemDoErro(e));}finally{esperar(false);}
 }
 useEffect(()=>{
   let ativo=true;
   ler(null);
   abFetch<Resposta>(auth,url+"?data="+consulta).then(r=>{
     if(ativo){ler(r);definir(r.plano);}
   }).catch(e=>{if(ativo)informar(mensagemDoErro(e));});
   return ()=>{ativo=false;};
 },[auth,url,consulta,vez]);
 function alterar(p:Partial<Plano>){definir({...plano,...p});confirmar(false);}
 function novoItem(g:Grupo){listar([...itens,{...g,item:"",unidade:"unidade",fator:null,dias:[new Date(consulta+"T12:00Z").getUTCDay()||7]}]);confirmar(false);}
 function editar(i:number,p:Partial<Item>){listar(itens.map((r,j)=>i===j?{...r,...p}:r));confirmar(false);}
 function ajustar(i:number,p:Partial<Preparo>){alterar({preparos:plano.preparos.map((r,j)=>i===j?{...r,...p}:r)});}
 function receber(lote:Pick<Plano,"grupos"|"preparos">&{itens:Item[];avisos?:string[]}){
   const a=[...(lote.avisos??[])];
   const grupos=plano.grupos.slice(),preparos=plano.preparos.slice(),linhas=itens.slice();
   for(const g of lote.grupos)if(!grupos.some(x=>normal(x.segmento)===normal(g.segmento)&&normal(x.grupo)===normal(g.grupo)))grupos.push(g);
   for(const p of lote.preparos){
     if(preparos.some(x=>normal(x.item)===normal(p.item))){a.push("Preparo já presente, mantido: "+p.item);continue;}
     preparos.push(p);
   }
   for(const r of lote.itens){
     if(linhas.some(x=>normal(x.item)===normal(r.item)&&normal(x.grupo)===normal(r.grupo)&&normal(x.segmento)===normal(r.segmento)&&x.dias.some(d=>r.dias.includes(d)))){a.push("Item repetido na prévia: "+r.item);continue;}
     linhas.push(r);
   }
   listar(linhas);alterar({grupos,preparos});alertas(a);
   informar("Confira o serviço, as unidades e os dias antes de salvar.");
 }
 async function arquivo(f:File){
   esperar(true);informar("");escrever("");confirmar(false);
   try{
     if(f.size>10*1024*1024)throw Error("Limite de 10 MB.");
     let t="";
     if(/\.xlsx?$/i.test(f.name)){
       t=await lerPlanilha(await f.arrayBuffer());
     }else if(/\.(txt|csv|tsv)$/i.test(f.name))t=await f.text();
     else t=(await abFetch<{texto:string}>(auth,"/cardapios/ler-briefing",{method:"POST",body:JSON.stringify({arquivo:await aBase64(f)})},{limiteMs:150000,mensagem:"Tempo de leitura excedido. Nenhum item foi salvo."})).texto;
     escrever(t);fonte(f.name);informar("Confira a tabela e clique em Revisar linhas.");
   }catch(e){informar(mensagemDoErro(e));}finally{esperar(false);}
 }
 async function salvar(){
   esperar(true);
   try{
     const r=await abFetch<{criados:number;preservados:number}>(auth,url,{method:"PUT",body:JSON.stringify({plano,itens,origem})});
     informar("Salvo. Inclusões: "+r.criados+". Já existentes: "+r.preservados+".");
     listar([]);escrever("");alertas([]);confirmar(false);fonte("Manual");recarregar(v=>v+1);atualizar();
   }catch(e){informar(mensagemDoErro(e));}finally{esperar(false);}
 }
 function imprimir(r:Resposta){
   const w=window.open("","_blank");
   if(!w){informar("Habilite a janela de impressão.");return;}
   w.opener=null;
   const doc=w.document;
   const style=doc.createElement("style");style.textContent="body{font:12px Arial}table{width:100%;border-collapse:collapse}td,th{border:1px solid #9aa;padding:5px;text-align:left}tr{break-inside:avoid}";doc.head.append(style);
   function titulo(s:string){const h=doc.createElement("h2");h.textContent=s;doc.body.append(h);}
   function tabela(colunas:string[],linhas:string[][]){
     const t=doc.createElement("table");doc.body.append(t);
     for(const s of colunas){const th=doc.createElement("th");th.textContent=s;(t.tHead?.rows[0]??t.createTHead().insertRow()).append(th);}
     const b=t.createTBody();for(const l of linhas){const tr=b.insertRow();for(const c of l)tr.insertCell().textContent=c;}
   }
   titulo("Briefing · "+servico.replaceAll("_"," ")+" · "+consulta.split("-").reverse().join("/")+" · PAX "+(r.pax??"pendente"));
   tabela(["Grupo","Item","Por pessoa","Quantidade","Medida"],r.itens.map(i=>[i.tipo,i.item,i.fator??"—",r.pax==null||i.fator==null?"Pendente":(r.pax*Number(i.fator)).toLocaleString("pt-BR"),i.unidade??"—"]));
   titulo("Pré-produção · demanda bruta");
   tabela(["Item","Quantidade","Medida","Hora","Responsável"],r.plano.preparos.flatMap((p,i)=>p.dias.includes(new Date(consulta+"T12:00Z").getUTCDay()||7)&&(!p.inicio||p.inicio<=consulta)&&(!p.fim||p.fim>=consulta)?[[p.item,r.quantidades[i]?.toLocaleString("pt-BR")??"Pendente",p.unidade,p.horario,p.responsavel]]:[]));
   w.print();
 }
 const alterado=leitura && (plano!==leitura.plano||itens.length>0);
 useEffect(()=>{
   pendencia?.(!!alterado||ocupado||!!texto.trim());
   return ()=>pendencia?.(false);
 },[pendencia,alterado,ocupado,texto]);
 return <details className="my-3 rounded-lg border p-3 text-sm">
  <summary className="cursor-pointer font-semibold">Grupos, importação e pré-produção</summary>
  <p role="status" className="my-2">{status}</p>
  {leitura && <fieldset disabled={ocupado} className="min-w-0 space-y-3 [&_input]:rounded [&_input]:border [&_input]:bg-background [&_input]:p-1 [&_button]:rounded [&_button]:border [&_button]:p-1.5">
   <div className="flex flex-wrap items-center gap-2">
    <input type="date" aria-label="Dia da produção" value={consulta} disabled={!!alterado} onChange={e=>{if(e.target.value){consultar(e.target.value);mostrarAnalise([]);mostrarCompras([]);carregarInsumos([]);informar("");}}}/>
    <b>PAX {leitura.pax??"pendente"}</b>
    <button type="button" disabled={!!alterado} onClick={()=>imprimir(leitura)}>Imprimir briefing salvo</button>
   </div>
   <button type="button" disabled={!!alterado||leitura.pax==null} onClick={()=>void necessidades()}>Consultar insumos e estoque do serviço</button>
   <button type="button" disabled={!!alterado} onClick={()=>void analisar()}>Vendi · recomendações do hotel e CMV do dia</button>
   {analise.map((linha,i)=><p className="border-l-2 pl-2" key={i}>{linha}</p>)}
   {insumos.map(i=><div key={i.insumoId+i.unidade} className="border-b py-2">
     <strong>{i.insumoNome}</strong> · {i.necessario} {i.unidade} necessários · {i.retirado??0} retirados · {i.pendente??"—"} pendentes · {i.disponivel} disponíveis · {i.comprar} a comprar
     {["g","kg","ml","l","un"].includes(i.unidade.toLowerCase())&&/^[0-9a-f-]{36}$/i.test(i.insumoId)&&i.necessario>(i.retirado??0)&&
      <form className="flex flex-wrap gap-2" onSubmit={e=>{
       e.preventDefault();const form=new FormData(e.currentTarget);
       void requisitar(i,String(form.get("setor")??""),Number(form.get("quantidade")));
      }}>
       <input required name="setor" aria-label="Setor solicitante" placeholder="Setor" maxLength={80}/>
       <input required name="quantidade" aria-label={"Quantidade em "+i.unidade} type="number" min="0.0001" max={i.necessario-(i.retirado??0)} step="0.0001"/>
       <button disabled={pedidos[consulta+servico+i.insumoId]==="ok"} type="submit">Solicitar retirada para {consulta.split("-").reverse().join("/")}</button>
      </form>}
   </div>)}
   {compras.map((c,i)=><p key={i}>{c}</p>)}
   <details>
     <summary>Gerar cardápios a partir da data selecionada</summary>
     <p>Até 62 dias. Usa as fichas do modelo semanal salvo. Por padrão mantém os cardápios existentes.</p>
     <label>Até <input type="date" value={fim} min={consulta} onChange={e=>terminar(e.target.value)}/></label>
     <label className="block"><input type="checkbox" checked={serie} onChange={e=>propagar(e.target.checked)}/> Atualizar também rascunhos futuros desta série. Preserva edições individuais, cardápios anteriores sem vínculo, ordens e retiradas.</label>
     <Dias valor={selecionados} editar={selecionar}/>
     <button type="button" disabled={!!alterado||!selecionados.length||fim<consulta} onClick={()=>void gerar()}>{serie?"Gerar e atualizar a série":"Gerar rascunhos"}</button>
   </details>
   <p>As alterações valem para este modelo semanal. A data acima consulta a produção salva.</p>
   {["cafe_manha","almoco","jantar"].includes(servico)&&<button type="button" onClick={()=>receber(referenciaAJ(servico,new Date(consulta+"T12:00Z").getUTCDay()||7))}>Carregar sugestões AJ para revisão</button>}
   <details><summary>Importar PDF, imagem, planilha ou texto</summary>
    <p>PDF digital usa extração de texto quando o formato é reconhecido. Outros PDFs e imagens usam leitura por IA. Para planilha ou texto use as colunas abaixo. O PAX vem do sistema.</p>
    <input type="file" className="max-w-full" accept=".pdf,.png,.jpg,.jpeg,.webp,.xls,.xlsx,.txt,.csv,.tsv" onChange={e=>{const f=e.target.files?.[0];if(f)void arquivo(f);e.target.value="";}}/>
    <p className="break-words">servico;segmento;grupo;item;por_pessoa;unidade;quantidade;dias;responsavel</p>
    <textarea className="w-full rounded border bg-background p-2" rows={6} value={texto} aria-label="Tabela original" onChange={e=>escrever(e.target.value)}/>
    <button type="button" disabled={!texto.trim()} onClick={()=>receber(lerTabela(texto,servico,new Date(consulta+"T12:00Z").getUTCDay()||7))}>Revisar linhas de {servico}</button>
   </details>
   {avisos.length>0&&<div className="max-h-40 overflow-y-auto rounded border p-2">{avisos.map((a,i)=><p key={i}>{a}</p>)}</div>}
   <h3>Segmentos e grupos · {plano.grupos.length}</h3>
   {plano.grupos.map((g,i)=><div key={i} className="flex flex-wrap gap-1">
    {(["segmento","grupo"] as const).map(k=><input key={k} aria-label={k} className="w-40" maxLength={55} value={g[k]} onChange={e=>alterar({grupos:plano.grupos.map((x,j)=>j===i?{...x,[k]:e.target.value}:x)})}/>)}
    <button type="button" onClick={()=>novoItem(g)}>+ Prato</button>
    <button type="button" disabled={!i} onClick={()=>alterar({grupos:ordenar(plano.grupos,i)})}>Subir</button>
    <button type="button" onClick={()=>alterar({grupos:plano.grupos.filter((_,j)=>i!==j)})}>Remover grupo</button>
   </div>)}
   <button type="button" onClick={()=>alterar({grupos:[...plano.grupos,{segmento:"",grupo:""}]})}>+ Grupo</button>
   <h3>Novos pratos · {itens.length}</h3>
   {itens.map((r,i)=><div key={i} className="flex flex-wrap gap-2 border-b pb-2">
     {(["segmento","grupo","item"] as const).map(k=><input key={k} aria-label={k} value={r[k]} className="w-40" onChange={e=>editar(i,{[k]:e.target.value})}/>)}
     <label>Por PAX <input className="w-24" type="number" step="0.0001" value={r.fator??""} onChange={e=>editar(i,{fator:numero(e.target.value)})}/></label>
     <select aria-label="Medida" value={r.unidade} className="bg-background" onChange={e=>editar(i,{unidade:e.target.value})}><option value="">Medida</option>{unidades.map(u=><option key={u}>{u}</option>)}</select>
     <Dias valor={r.dias} editar={dias=>editar(i,{dias})}/>
     <button type="button" onClick={()=>{listar(itens.filter((_,j)=>j!==i));confirmar(false);}}>Remover</button>
   </div>)}
   <h3>Pré-produção · {plano.preparos.length}</h3>
   <p>Informe a base da receita para calcular a demanda bruta antes de descontar estoque. Validade em horas.</p>
   {plano.preparos.map((p,i)=><details key={i} className="rounded border p-2">
    <summary>{p.item||"Novo preparo"} · {p.dias.map(n=>semana[n-1]).join(", ")} · {alterado?"Revisar":leitura.quantidades[i]?.toLocaleString("pt-BR")??"—"} {p.unidade}</summary>
    <div className="my-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
     {(["item","unidade","responsavel","horario","inicio","fim"] as const).map(k=><label key={k}>{({item:"Item",unidade:"Medida",responsavel:"Responsável",horario:"Horário",inicio:"Início",fim:"Fim"})[k]}<input className="w-full" type={k==="horario"?"time":k==="inicio"||k==="fim"?"date":"text"} value={p[k]??""} onChange={e=>ajustar(i,{[k]:e.target.value||(["inicio","fim"].includes(k)?null:"")})}/></label>)}
     {(["referencia","base","validade","cobertura","rendimento"] as const).map(k=><label key={k}>{({referencia:"Quantidade",base:"PAX de referência",validade:"Validade",cobertura:"Cobertura %",rendimento:"Rendimento %"})[k]}<input className="w-full" type="number" step="any" value={p[k]??""} onChange={e=>ajustar(i,{[k]:numero(e.target.value)})}/></label>)}
    </div>
    <Dias valor={p.dias} editar={dias=>ajustar(i,{dias})}/>
    <button type="button" onClick={()=>alterar({preparos:[...plano.preparos,{...p,item:p.item+" (cópia)"}]})}>Duplicar</button>
    <button type="button" onClick={()=>alterar({preparos:plano.preparos.filter((_,j)=>i!==j)})}>Remover preparo</button>
   </details>)}
   <button type="button" onClick={()=>alterar({preparos:[...plano.preparos,preparo()]})}>+ Preparo</button>
   {alterado&&<div className="space-y-2 border-t pt-2">
     <label className="block"><input type="checkbox" checked={confirmado} onChange={e=>confirmar(e.target.checked)}/> Revisei serviço, dias, unidades, porções e possíveis duplicatas. Manter os pratos existentes.</label>
     <button type="button" disabled={!confirmado||itens.some(i=>!unidades.includes(i.unidade)||!i.item.trim()||!i.dias.length)} className="bg-primary text-primary-foreground disabled:opacity-50" onClick={()=>void salvar()}>Salvar programação e incluir pratos</button>
   </div>}
  </fieldset>}
 </details>;
}
