import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@/contexts/AuthContext";
import { abFetch, mensagemApi } from "@/lib/ab/http";
import RestaurantModulesNav from "@/pages/hotelaria/RestaurantModulesNav";

type Produto={id:string;nome:string;preco:number;destino:string};
type Pedido={id:string;mesa:string;reserva?:string;situacao:string;itens:(Produto & {quantidade:number})[];valores?:{bruto:number;total:number;desconto:number;servico:number;gorjeta:number};meio?:string;documento?:string;recibo?:string};
type Resumo={abertos:number;vendas:number;estornos:number;esperado:number;meios:Record<string,number>;diferenca:number;semDocumento:number};
type Painel={perfil:string;turno:string|null;produtos:Produto[];pedidos:Pedido[];quartos:{id:string;code:string}[];
  origens:{origem:string;nome:string;id:string;unidade:string}[];locais:{id:string;name:string}[];
  resumo:Resumo|null;historico:{id:string;fechado_em:string;resumo:Resumo}[];
  eventos:{usuario:string;acao:string;alvo:string;instante:string;motivo:string|null}[]};
type Acao=(cmd:Record<string,unknown>,apos?:()=>void)=>Promise<void>;
const moeda=(n:number)=>(n/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const cent=(v:string)=>Math.round(Number(v.replace(",","."))*100);
const campo="min-w-0 rounded-md border bg-background p-2 text-sm";
const botao="rounded-md border px-3 py-2 text-sm disabled:opacity-50 hover:bg-muted";
const primario="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50";
const bloco="rounded-xl border bg-card p-4 space-y-3";
function form(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  const f=new FormData(e.currentTarget);
  return (campo:string)=>String(f.get(campo)??"").trim();
}
function Valor({nome,label,obrigatorio=false}:{nome:string;label:string;obrigatorio?:boolean}){
  return <label className="grid gap-1">{label}<input name={nome} className={campo} inputMode="decimal" required={obrigatorio} pattern="[0-9]+([.,][0-9]{1,2})?" placeholder="0,00"/></label>;
}
function Pagamento({p,admin,agir}:{p:Pedido;admin:boolean;agir:Acao}){
  const [meio,mudar]=useState("dinheiro");
  const [v,set]=useState({desconto:"",taxa:"",gorjeta:""});
  const desconto=cent(v.desconto),taxa=cent(v.taxa),gorjeta=cent(v.gorjeta);
  const liquido=p.valores!.bruto-desconto;
  const total=liquido+Math.round(liquido*taxa/10000)+gorjeta;
  return <form className="grid gap-2 sm:grid-cols-2" onSubmit={e=>{
    const f=form(e);
    void agir({acao:"pagar",id:p.id,meio,desconto,taxa,gorjeta,total,motivo:f("motivo")||undefined,recibo:f("recibo")||undefined});
  }}>
    <label className="grid">Destino<select className={campo} value={meio} onChange={e=>mudar(e.target.value)}>
      <option value="dinheiro">Dinheiro</option><option value="pix">Pix confirmado</option>
      <option value="credito">Crédito confirmado</option><option value="debito">Débito confirmado</option>
      {p.reserva&&<option value="quarto">Conta da hospedagem vinculada</option>}
    </select></label>
    {(["desconto","taxa","gorjeta"] as const).map(k=>k==="desconto"&&!admin?null:<label className="grid" key={k}>
      {{desconto:"Desconto (R$)",taxa:"Serviço (%)",gorjeta:"Gorjeta (R$)"}[k]}
      <input className={campo} inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" placeholder="0,00" value={v[k]} onChange={e=>set({...v,[k]:e.target.value})}/></label>)}
    {desconto>0&&<input required minLength={5} className={campo} name="motivo" placeholder="Motivo do desconto"/>}
    {meio!=="dinheiro"&&meio!=="quarto"&&<input required minLength={3} className={campo} name="recibo" placeholder="Referência externa, sem dados de cartão"/>}
    <label className="sm:col-span-2"><input type="checkbox" key={meio+total} required/> {meio==="quarto"?"Conferi a hospedagem e a autorização do hóspede":"Conferi o recebimento fora do sistema"}</label>
    <button className={primario} disabled={!(total>0&&liquido>0&&taxa<=10000)}>{meio==="quarto"?"Lançar no quarto":"Registrar pagamento"} · {moeda(total)}</button>
  </form>;
}
function Operacao({auth}:{auth:{tenantId:string;token:string}}){
  const [d,dados]=useState<Painel>();
  const [msg,aviso]=useState("Consultando caixa…");
  const [itens,lista]=useState<Record<string,number>>({});
  const [filtro,buscar]=useState("");
  const [via,imprimir]=useState<{p:Pedido;destino:string;copia:boolean}>();
  const [ocupado,aguarde]=useState(false);
  const trava=useRef(false), ultima=useRef({texto:"",chave:""});
  const ler=useCallback(async()=>dados(await abFetch<Painel>(auth,"/pdv")),[auth]);
  useEffect(()=>{void ler().then(()=>aviso("")).catch(e=>aviso(mensagemApi(e)));},[ler]);
  useEffect(()=>{
    if(!via)return;
    const timer=setTimeout(()=>{try{window.print();}finally{imprimir(undefined);}},150);
    return ()=>clearTimeout(timer);
  },[via]);
  const agir:Acao=async(comando,apos)=>{
    if(trava.current)return;
    trava.current=true;aguarde(true);aviso("Processando…");
    const texto=JSON.stringify(comando);
    if(ultima.current.texto!==texto) ultima.current={texto,chave:crypto.randomUUID()};
    try{
      const resposta=await abFetch<{repetido?:boolean}>(auth,"/pdv",{method:"POST",body:JSON.stringify({chave:ultima.current.chave,comando})});
      ultima.current={texto:"",chave:""};
      if(!resposta.repetido||comando.acao!=="imprimir")apos?.();
      aviso(resposta.repetido?"Operação já registrada. Confira a lista.":"Operação registrada.");
      try{await ler();}catch{dados(undefined);aviso("Registrado. Atualize a lista antes de continuar.");}
    }catch(e){aviso(mensagemApi(e));}
    finally{trava.current=false;aguarde(false);}
  };
  const admin=d?.perfil==="admin",caixa=admin||d?.perfil==="caixa",vender=caixa||d?.perfil==="garcom";
  const cesta=d?.produtos.filter(p=>Number(itens[p.id])>0).map(p=>({id:p.id,preco:p.preco,quantidade:itens[p.id]!}))??[];
  return <main className="mx-auto max-w-6xl space-y-4 p-4 text-sm">
    <RestaurantModulesNav/>
    <div className="flex items-center justify-between"><h1 className="text-xl font-semibold">Comandas e caixa</h1>
      <button disabled={ocupado} className={botao} onClick={()=>void ler().then(()=>aviso("Atualizado.")).catch(e=>aviso(mensagemApi(e)))}>Atualizar</button></div>
    {msg&&<p role="status" className="sticky top-2 z-10 rounded-lg border bg-background p-3">{msg}</p>}
    {d&&<fieldset disabled={ocupado} className="min-w-0 space-y-4">
      {caixa&&<p>Pagamentos e documentos fiscais são conferidos externamente. Registre aqui as referências.</p>}
      {!d.turno&&(caixa?<form className={bloco} onSubmit={e=>{const f=form(e);void agir({acao:"abrir",abertura:cent(f("inicio"))});}}>
        <Valor nome="inicio" label="Fundo de caixa (R$)" obrigatorio/><button className={primario}>Abrir turno</button></form>:<p>Caixa fechado.</p>)}
      {d.turno&&vender&&<form className={bloco} onSubmit={e=>{const f=form(e),el=e.currentTarget;
        void agir({acao:"pedido",mesa:f("mesa"),reserva:f("quarto")||undefined,itens:cesta,turno:d.turno},()=>{lista({});buscar("");el.reset();});
      }}>
        <h2 className="font-semibold">Nova comanda</h2>
        <div className="grid gap-2 sm:grid-cols-3">
          <input required name="mesa" maxLength={60} className={campo} aria-label="Mesa ou comanda" placeholder="Mesa ou comanda"/>
          <select className={campo} name="quarto" aria-label="Hospedagem"><option value="">Sem vínculo com quarto</option>
            {d.quartos.map(q=><option key={q.id} value={q.id}>Quarto {q.code} · {q.id.slice(0,8)}</option>)}</select>
          <input className={campo} value={filtro} onChange={e=>buscar(e.target.value)} placeholder="Buscar no cardápio"/></div>
        <div className="grid max-h-72 gap-2 overflow-auto sm:grid-cols-2">
          {d.produtos.filter(p=>itens[p.id]||p.nome.toLowerCase().includes(filtro.toLowerCase())).map(p=>
          <label key={p.id} className="flex items-center justify-between gap-2 border-b p-2">
            <span>{p.nome} · {moeda(p.preco)} <small>{p.destino}</small></span>
            <input className={campo+" w-20"} type="number" min={0} max={999} value={itens[p.id]??""} placeholder="0" onChange={e=>lista({...itens,[p.id]:Number(e.target.value)})}/></label>)}
        </div>
        {!d.produtos.length&&<p>O administrador precisa cadastrar os itens de venda.</p>}
        <button className={primario} disabled={!cesta.length}>Enviar e baixar estoque · {moeda(cesta.reduce((t,i)=>t+i.preco*i.quantidade,0))}</button>
      </form>}
      {d.pedidos.map(p=><details className={bloco} key={p.id+p.situacao} open={d.perfil==="cozinha"}>
        <summary className="cursor-pointer font-semibold">{p.mesa} · {p.id.slice(0,8)} · {p.situacao} {p.valores&&moeda(p.valores.total)} {p.meio} {p.reserva&&"· Quarto "+(d.quartos.find(q=>q.id===p.reserva)?.code??p.reserva.slice(0,8))}</summary>
        {p.itens.map(i=><p key={i.id}>{i.quantidade} × {i.nome} · {i.destino} · {moeda(i.quantidade*i.preco)}</p>)}
        {d.perfil!=="auditor"&&<div className="flex flex-wrap gap-2">
          {(p.situacao==="enviado"?[...new Set(p.itens.map(i=>i.destino))]:p.situacao==="pago"?["cliente"]:[]).map(destino=>
            <span key={destino}>{[false,true].map(copia=><button key={String(copia)} className={botao} onClick={()=>void agir({acao:"imprimir",id:p.id,destino,reimpressao:copia},()=>imprimir({p,destino,copia}))}>{copia?"Reimprimir":"Imprimir"} · {destino}</button>)}</span>)}</div>}
        {caixa&&p.situacao==="enviado"&&<Pagamento p={p} admin={admin} agir={agir}/>}
        {caixa&&p.situacao==="pago"&&(p.documento?<p>Documento fiscal externo · {p.documento}</p>:
          <form onSubmit={e=>{const f=form(e);void agir({acao:"fiscal",id:p.id,documento:f("doc")});}}>
            <input name="doc" required minLength={3} className={campo} placeholder="Referência do documento emitido"/><button className={botao}>Vincular documento</button></form>)}
        {admin&&["enviado","pago"].includes(p.situacao)&&<details><summary>Cancelar ou estornar</summary>
          <form className="grid gap-2 pt-2" onSubmit={e=>{const f=form(e);void agir({acao:"cancelar",id:p.id,motivo:f("motivo"),retornar:f("retorno")==="sim",comprovante:f("comp")||undefined,cancelamentoFiscal:f("fiscal")||undefined});}}>
            <input className={campo} required name="motivo" minLength={5} placeholder="Motivo"/>
            <select className={campo} required name="retorno"><option value="">Destino dos insumos</option><option value="nao">Já consumidos ou preparados • manter baixa</option><option value="sim">Conferidos e não utilizados • devolver estoque</option></select>
            {p.recibo&&<input className={campo} required name="comp" placeholder="Referência do estorno externo"/>}
            {p.documento&&<input className={campo} required name="fiscal" placeholder="Protocolo de cancelamento fiscal"/>}
            <label><input required type="checkbox"/> Conferi a reversão integral da comanda</label><button className={botao}>Confirmar reversão</button>
          </form></details>}
      </details>)}
      {d.resumo&&<section className={bloco}><h2 className="font-semibold">Turno atual · {d.resumo.abertos} em aberto</h2>
        <p>Vendas {moeda(d.resumo.vendas)} · Estornos {moeda(d.resumo.estornos)} · Dinheiro esperado {moeda(d.resumo.esperado)}</p>
        <div className="flex flex-wrap gap-3">{Object.entries(d.resumo.meios).map(([k,v])=><span key={k}>{k} · {moeda(v)}</span>)}</div>
        {caixa&&<details><summary>Fechar turno</summary>
          <form className="grid gap-2 pt-2" onSubmit={e=>{const f=form(e);void agir({acao:"fechar",id:d.turno,contado:cent(f("contado")),motivo:f("motivo")||undefined});}}>
            <Valor nome="contado" label="Dinheiro contado (R$)" obrigatorio/>
            <input className={campo} name="motivo" placeholder="Justificativa se houver diferença"/>
            <label><input required type="checkbox"/> Conferi pagamentos e documentos. O fechamento bloqueia alterações.</label>
            <button disabled={!!d.resumo.abertos} className={primario}>Confirmar fechamento</button>
          </form></details>}
      </section>}
      {admin&&<details className={bloco} open={!d.produtos.length}><summary>Cardápio de venda</summary>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={e=>{
          const f=form(e),el=e.currentTarget,origem=d.origens.find(o=>o.origem+":"+o.id===f("origem"));
          if(!origem)return;
          void agir({acao:"produto",origem:origem.origem,origemId:origem.id,local:f("local"),destino:f("destino"),nome:f("nome"),
            preco:cent(f("preco")),unidade:origem.origem==="ficha"?"un":origem.unidade,consumo:Number(f("consumo")||1)},()=>el.reset());
        }}>
          <input className={campo} required name="nome" placeholder="Nome de venda" minLength={2}/>
          <Valor nome="preco" label="Preço de venda (R$)" obrigatorio/>
          <select className={campo} name="origem" required><option value="">Receita ou insumo</option>
            {d.origens.filter(i=>["g","ml","un"].includes(i.unidade)).map(i=><option key={i.origem+i.id} value={i.origem+":"+i.id}>{i.origem} · {i.nome} ({i.unidade})</option>)}</select>
          <label>Consumo por item em g, ml ou un. Receita usa uma porção.
            <input name="consumo" className={campo+" w-full"} type="number" min="0.0001" step="0.0001" defaultValue={1} required/></label>
          <select className={campo} name="local" required><option value="">Estoque de saída</option>{d.locais.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <select className={campo} name="destino"><option value="cozinha">Cozinha</option><option value="bar">Bar</option></select>
          <button className={primario}>Adicionar ao cardápio</button>
        </form>
        {d.produtos.map(i=><p key={i.id}>{i.nome} · {moeda(i.preco)} <button className={botao} onClick={()=>{if(window.confirm("Inativar "+i.nome+" para novas comandas?"))void agir({acao:"inativar",id:i.id});}}>Inativar</button></p>)}
      </details>}
      {!!d.historico.length&&<details className={bloco}><summary>Últimos fechamentos</summary>{d.historico.map(h=><p key={h.id}>{new Date(h.fechado_em).toLocaleString("pt-BR")} · Vendas {moeda(h.resumo.vendas)} · Diferença {moeda(h.resumo.diferenca)} · {h.resumo.semDocumento} sem referência fiscal</p>)}</details>}
      {!!d.eventos.length&&<details className={bloco}><summary>Histórico de ações</summary>{d.eventos.map((ev,i)=><p key={i}>{new Date(ev.instante).toLocaleString("pt-BR")} · {ev.acao} · {ev.alvo.slice(0,8)} · {ev.usuario} {ev.motivo}</p>)}</details>}
    </fieldset>}
    {via&&createPortal(<section id="via-ab" className="hidden print:block">
      <style>{'@media print{body > :not(#via-ab){display:none!important}#via-ab{display:block!important;color:black;background:white}}'}</style>
      <h1>{via.copia?"REIMPRESSÃO · ":""}{via.destino.toUpperCase()} · {via.p.mesa}</h1>
      <p>Comanda {via.p.id}</p>
      {via.p.itens.filter(i=>via.destino==="cliente"||via.destino===i.destino).map(i=><p key={i.id}>{i.quantidade} × {i.nome} {via.destino==="cliente"&&moeda(i.preco*i.quantidade)}</p>)}
      {via.destino==="cliente"&&via.p.valores&&<><p>Desconto {moeda(via.p.valores.desconto)} · Serviço {moeda(via.p.valores.servico)} · Gorjeta {moeda(via.p.valores.gorjeta)}</p>
        <p>Total {moeda(via.p.valores.total)} · {via.p.meio}</p><p>Comprovante sem valor fiscal</p></>}
    </section>,document.body)}
  </main>;
}
export default function Pdv(){
  const {token,user}=useAuth();
  const tenantId=user?.tenantId??"";
  const auth=useMemo(()=>({token:token??"",tenantId}),[token,tenantId]);
  return auth.token&&tenantId?<Operacao key={tenantId+":"+user?.id} auth={auth}/>:null;
}
