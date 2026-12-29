import { useRef, useState } from "react";
import { FileUp } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { listarCardapios, listarFichas, listarInsumos, type AbAuth, type CardapioServico, type FichaTecnica, type InsumoCatalogo } from "@/lib/ab/client";
import { abFetch, mensagemApi } from "@/lib/ab/http";
import { daFicha, type EventoDia, type Registro, type ServicoDia, type PratoDia } from "./agenda-dia";
import { consumoImportado, ajustarLote, datasSelecionadas, lerCardapios, normalizar, validarLinhas, type LinhaImportada } from "./importacao-dia";

type Props = { auth: AbAuth; data: string; servicos: ServicoDia[]; servico?: CardapioServico; fechado: () => void; salvo: (mensagem: string) => void };
const input = "w-full min-w-0 rounded border bg-background p-2 text-sm";
const botao = "rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-50";
const primario = botao+" bg-primary text-primary-foreground";
const dias = ["Seg","Ter","Qua","Qui","Sex","Sáb","Dom"];
function base64(f: File): Promise<string> {
  return new Promise((resolve,reject) => {
    const reader=new FileReader();
    reader.onerror=()=>reject(Error("Não foi possível ler o arquivo."));
    reader.onload=()=>resolve(String(reader.result).split(",")[1]??"");
    reader.readAsDataURL(f);
  });
}
export default function ImportarCardapiosDia({auth,data,servicos,servico,fechado,salvo}:Props) {
  const [texto,setTexto]=useState(""), [origem,setOrigem]=useState("Texto colado");
  const [inicio,setInicio]=useState(data), [fim,setFim]=useState(data), [semanal,setSemanal]=useState(false);
  const [diasSemana,setDias]=useState([1,2,3,4,5,6,7]);
  const [padrao,setPadrao]=useState<CardapioServico|"">(servico??"");
  const [linhas,setLinhas]=useState<LinhaImportada[]>([]), [avisos,setAvisos]=useState<string[]>([]);
  const [fichas,setFichas]=useState<FichaTecnica[]>([]), [catalogo,setCatalogo]=useState<InsumoCatalogo[]>([]);
  const [pronto,setPronto]=useState(false), [ocupado,setOcupado]=useState(false), [erro,setErro]=useState("");
  const [confirmar,setConfirmar]=useState(false), [substituir,setSubstituir]=useState(false);
  const [selecao,setSelecao]=useState(new Set<number>());
  const [destino,setDestino]=useState(""), [grupoLote,setGrupoLote]=useState("");
  const antigas=linhas.filter(l=>l.data && l.data<inicio).length;
  function aplicarLote(){
    try {
      setLinhas(ajustarLote(linhas,selecao,destino,grupoLote));
      setSelecao(new Set());setConfirmar(false);setErro("");setDestino("");setGrupoLote("");
    }catch(e){setErro(mensagemApi(e));}
  }
  const lock=useRef(false);
  const habilitados=servicos.filter(s=>s.chave!=="outro");
  const mapaServicos=new Map(habilitados.map(s=>[s.chave,s]));
  function editar(i:number, campos:Partial<LinhaImportada>) {
    setLinhas(ls=>ls.map((l,j)=>i===j?{...l,...campos}:l));setConfirmar(false);
  }
  function voltar() {
    if(lock.current)return;
    if((texto.trim()||linhas.length)&&!window.confirm("Descartar a importação ainda não salva?"))return;
    fechado();
  }
  async function lerArquivo(f:File) {
    if(lock.current)return;
    lock.current=true;setOcupado(true);setErro("");setPronto(false);setConfirmar(false);
    try {
      if(f.size>10*1024*1024)throw Error("O limite é 10 MB.");
      let t="";
      if(/\.xlsx?$/i.test(f.name)) {
        const x=await import("xlsx");
        const livro=x.read(await f.arrayBuffer(),{type:"array",sheetRows:1001,cellDates:true});
        if(livro.SheetNames.some(n=>livro.Sheets[n]?.["!fullref"]))throw Error("Divida a planilha em abas de até mil linhas.");
        t=livro.SheetNames.map(n=>"# Aba: "+n+"\n"+x.utils.sheet_to_csv(livro.Sheets[n]!,{FS:";",blankrows:false,dateNF:"yyyy-mm-dd"})).join("\n");
      } else if(/\.(txt|csv|tsv)$/i.test(f.name)) t=await f.text();
      else t=(await abFetch<{texto:string}>(auth,"/cardapios/ler-briefing",{
        method:"POST",body:JSON.stringify({arquivo:await base64(f),modo:"diario",nome:f.name})
      },{limiteMs:150000,mensagem:"A leitura demorou demais. Nenhum cardápio foi gravado."})).texto;
      if(!t.trim())throw Error("Nenhum texto encontrado. Cole o conteúdo do cardápio.");
      setTexto(t);setOrigem(f.name);
    }catch(e){setErro(mensagemApi(e));}finally{lock.current=false;setOcupado(false);}
  }
  async function interpretar(){
    if(lock.current)return;
    if(!texto.trim()||texto.length>100000){setErro("Cole o documento com até 100 mil caracteres.");return;}
    lock.current=true;setOcupado(true);setErro("");setConfirmar(false);
    try{
      const r=await abFetch<{texto:string}>(auth,"/cardapios/ler-briefing",{method:"POST",body:JSON.stringify({texto,modo:"diario"})},
        {limiteMs:150000,mensagem:"A leitura demorou. O documento original foi mantido."});
      if(!r.texto.trim())throw Error("A leitura não encontrou pratos.");
      setTexto(r.texto);
    }catch(e){setErro(mensagemApi(e));}finally{lock.current=false;setOcupado(false);}
  }
  async function revisar(){
    if(lock.current)return;
    lock.current=true;setOcupado(true);setErro("");setConfirmar(false);setPronto(false);
    try {
      if(!texto.trim())throw Error("Selecione um arquivo ou cole o cardápio.");
      if(texto.length>200000)throw Error("Divida o documento em partes menores.");
      const r=lerCardapios(texto,inicio,padrao);
      if(!r.linhas.length)throw Error("Nenhum prato reconhecido. Confira as colunas do arquivo.");
      if(r.linhas.length>1000)throw Error("Divida o documento em lotes de até mil linhas.");
      const [fs,cs]=await Promise.all([listarFichas(auth),listarInsumos(auth)]);
      const ativas=fs.filter(f=>f.ativo&&(f as FichaTecnica & {categoria?:string}).categoria!=="agenda_dia");
      setFichas(ativas);setCatalogo(cs);
      let l=r.linhas.map(item=>{
        const candidatas=ativas.filter(f=>normalizar(f.nome)===normalizar(item.prato)&&f.insumos.length>0&&f.insumos.every(i=>i.unidadeBase==="g"));
        return {...item,hora:item.hora||mapaServicos.get(item.servico)?.horario?.slice(0,5)||"",
          fichaId:candidatas.length===1?candidatas[0]!.id:""};
      });
      if(semanal){
        const ds=datasSelecionadas(inicio,fim,diasSemana);
        if(!ds.length)throw Error("Nenhum dia selecionado no intervalo.");
        if(l.some(x=>x.data!==inicio))throw Error("O arquivo contém datas próprias. Desmarque repetição para preservar cada data.");
        if(ds.length*l.length>1000)throw Error("Divida o período de repetição.");
        l=ds.flatMap(d=>l.map(x=>({...x,data:d})));
      }
      setSelecao(new Set());setDestino("");setGrupoLote("");setLinhas(l);setAvisos(r.avisos);setPronto(true);
    }catch(e){setErro(mensagemApi(e));}finally{lock.current=false;setOcupado(false);}
  }
  function montarPrato(l:LinhaImportada):PratoDia {
    let p:PratoDia={nome:l.prato.trim(),grupo:l.grupo.trim(),percentual:Number(l.percentual.replace(",","."))||0,preparo:"",insumos:[]};
    const f=fichas.find(x=>x.id===l.fichaId);
    if(f) {
      const receita=daFicha(f,l.grupo.trim(),catalogo);
      p={...receita,nome:p.nome,percentual:p.percentual};
    }
    const nota="Importado de "+origem+". Consumo informado: "+(l.fator||"pendente")+" "+l.unidade+". Linha: "+l.fonte;
    return {...p,preparo:[p.preparo,nota].filter(Boolean).join("\n\n").slice(0,5000)};
  }
  async function gravar() {
    if(lock.current||!confirmar)return;
    lock.current=true;setOcupado(true);setErro("");
    try{
      const grupos=validarLinhas(linhas);
      if([...grupos.values()].some(g=>!mapaServicos.has(g[0]!.servico)))throw Error("Selecione serviços ativos configurados no hotel.");
      const datas=[...new Set(linhas.map(l=>l.data))].sort();
      // Fonte oficial existente: calendário, nunca PAX do documento.
      const registros=new Map<string,Registro[]>();
      const bases=new Map<string,Record<string,{equivalentes:number|null;pessoas:number|null}>>();
      for(const d of datas){
        const [ls,c]=await Promise.all([
          listarCardapios(auth,{data:d,incluirInativos:true}) as Promise<Registro[]>,
          abFetch<{days:{data:string;servicos:Record<string,{equivalentes:number|null;pessoas:number|null}>}[]}>(auth,"/calendario?inicio="+encodeURIComponent(d)+"&dias=1"),
        ]);
        registros.set(d,ls.filter(x=>x.status!=="cancelado"));
        bases.set(d,c.days.find(x=>x.data===d)?.servicos??{});
      }
      const eventos:EventoDia[]=[], pulados:string[]=[];
      for(const g of grupos.values()){
        const l=g[0]!, s=mapaServicos.get(l.servico)!;
        const prato=g.map(montarPrato);
        const menu={nome:s.rotulo.slice(0,120),grupos:[...new Set(prato.map(p=>p.grupo))],pratos:prato};
        const ex=(registros.get(l.data)??[]).filter(x=>x.servico===l.servico);
        const antigo=ex.length===1?ex[0]:undefined;
        if(ex.length&&(!substituir||!antigo?.agendaDia||antigo.ativo||antigo.modeloId||antigo.status!=="rascunho"||l.data<new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date()))){
          pulados.push(l.data+" · "+s.rotulo);continue;
        }
        const b=bases.get(l.data)?.[l.servico];
        const base=b?.equivalentes??b?.pessoas??0;
        eventos.push({data:l.data,servico:l.servico as CardapioServico,evento:s.rotulo,hora:l.hora,
          base:Math.max(0,Number(base)||0),ativo:false,menu,origemImportacao:true,alternativas:antigo?.agendaDia?.alternativas??[],
          ...(antigo?{id:antigo.id,atualizado:antigo.updatedAt}:{})});
      }
      if(!eventos.length)throw Error("Nenhum novo cardápio: já existem registros para "+pulados.join(", ")+".");
      const r=await abFetch<{ids:string[]}>(auth,"/agenda-dia",{method:"POST",
        body:JSON.stringify({eventos,importacao:true})},{limiteMs:120000,mensagem:"A gravação demorou. Reabra a agenda para conferir antes de repetir."});
      salvo(r.ids.length+" cardápio(s) salvo(s) como rascunho."+(pulados.length?" Preservados: "+pulados.join(", ")+".":""));
    }catch(e){setErro(mensagemApi(e));}finally{lock.current=false;setOcupado(false);}
  }
  return <Dialog open onOpenChange={v=>{if(!v)voltar();}}>
    <DialogContent className="max-h-[90dvh] w-[calc(100%_-_1rem)] max-w-3xl overflow-y-auto p-4 text-sm">
      <DialogTitle className="flex items-center gap-2"><FileUp size={18}/> Importar cardápios</DialogTitle>
      <DialogDescription>Selecione o arquivo, revise cada prato e salve na agenda. Nenhum custo ou ocupação é inventado.</DialogDescription>
      <fieldset className="min-w-0 space-y-3" disabled={ocupado}>
      {!pronto ? <>
        <label className="block">Arquivo (PDF, Excel, Word .docx, imagem ou texto)
          <input className={input} type="file" accept=".pdf,.xlsx,.xls,.docx,.txt,.csv,.tsv,.png,.jpg,.jpeg,.webp" onChange={e=>{const f=e.target.files?.[0];if(f)void lerArquivo(f);e.target.value="";}}/>
        </label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label>Data padrão<input className={input} type="date" value={inicio} onChange={e=>{setInicio(e.target.value);setFim(e.target.value);}}/></label>
          <label>Serviço padrão<select className={input} value={padrao} onChange={e=>setPadrao(e.target.value as CardapioServico|"")}>
            <option value="">Escolher na revisão</option>{habilitados.map(s=><option key={s.chave} value={s.chave}>{s.rotulo}</option>)}</select></label>
        </div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={semanal} onChange={e=>setSemanal(e.target.checked)}/> Repetir em um período (até 62 dias)</label>
        {semanal&&<><label>Até<input className={input} type="date" min={inicio} value={fim} onChange={e=>setFim(e.target.value)}/></label>
          <div className="flex flex-wrap gap-2">{dias.map((n,i)=><label key={n} className="flex items-center gap-1"><input type="checkbox" checked={diasSemana.includes(i+1)} onChange={e=>setDias(ds=>e.target.checked?[...ds,i+1]:ds.filter(d=>d!==i+1))}/>{n}</label>)}</div></>}
        <label className="block">Ou cole os cardápios
          <textarea className={input+" min-h-32"} value={texto} onChange={e=>setTexto(e.target.value)} placeholder={"data;servico;hora;grupo;prato;fator;unidade\n2026-12-31;jantar;19:30;Proteínas;Salmão;1;porcao\nOu um prato por linha."}/></label>
        <div className="flex flex-wrap gap-2"><button type="button" className={botao} disabled={!texto.trim()} onClick={()=>void interpretar()}>Interpretar com IA</button>
        <button type="button" className={primario} onClick={()=>void revisar()}>Revisar importação</button></div>
        <p className="text-xs text-muted-foreground">Para planilhas com colunas por dia ou textos sem padrão, use Interpretar com IA antes de revisar.</p>
      </> : <>
        <div className="flex flex-wrap items-center justify-between gap-2"><b>{linhas.length} prato(s) para revisar</b><button type="button" className={botao} onClick={()=>{setPronto(false);setConfirmar(false);}}>Voltar ao documento</button></div>
        {avisos.length>0&&<div className="rounded border p-2"><b>Pendências da leitura</b><ul className="max-h-32 list-disc overflow-y-auto pl-5">{avisos.map((a,i)=><li key={i}>{a}</li>)}</ul></div>}
        <p className="text-muted-foreground">Vínculo de ficha e percentual são opcionais no rascunho. Complete-os no editor antes de usar na operação. A unidade original fica na observação; não há conversão automática de peso, volume ou unidade.</p>
        {antigas>0&&<p role="alert">{antigas} prato(s) com data anterior à data padrão. Confira o destino antes de salvar.</p>}
        <div className="flex flex-wrap items-end gap-2">
          <label><input type="checkbox" checked={linhas.length>0&&selecao.size===linhas.length}
            onChange={e=>setSelecao(new Set(e.target.checked?linhas.map((_,i)=>i):[]))}/> Todos ({selecao.size})</label>
          <label>Nova data<input type="date" className={input} value={destino} onChange={e=>setDestino(e.target.value)}/></label>
          <label className="min-w-36 flex-1">Novo grupo<input className={input} maxLength={120} list="ab-grupos-revisao" value={grupoLote} onChange={e=>setGrupoLote(e.target.value)}/></label>
          <datalist id="ab-grupos-revisao">{[...new Set(linhas.map(l=>l.grupo))].map(g=><option key={g} value={g}/>)}</datalist>
          <button type="button" className={botao} disabled={!selecao.size||(!destino&&!grupoLote.trim())} onClick={aplicarLote}>Aplicar aos selecionados</button>
        </div>
        <div className="max-h-[45dvh] space-y-2 overflow-y-auto">
        {linhas.map((l,i)=><div key={i} className="space-y-2 rounded-lg border p-2">
          <label><input type="checkbox" checked={selecao.has(i)} onChange={e=>{
            const nova=new Set(selecao);if(e.target.checked)nova.add(i);else nova.delete(i);setSelecao(nova);
          }}/> {l.prato}</label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <label>Data<input className={input} type="date" value={l.data} onChange={e=>editar(i,{data:e.target.value})}/></label>
            <label>Serviço<select className={input} value={l.servico} onChange={e=>editar(i,{servico:e.target.value as CardapioServico|"",hora:mapaServicos.get(e.target.value)?.horario?.slice(0,5)||""})}><option value="">Escolher</option>{habilitados.map(s=><option key={s.chave} value={s.chave}>{s.rotulo}</option>)}</select></label>
            <label>Horário<input className={input} type="time" value={l.hora} onChange={e=>editar(i,{hora:e.target.value})}/></label>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label>Grupo<input className={input} maxLength={120} value={l.grupo} onChange={e=>editar(i,{grupo:e.target.value})}/></label>
            <label>Prato<input className={input} maxLength={120} value={l.prato} onChange={e=>editar(i,{prato:e.target.value,fichaId:""})}/></label>
            <label>Ficha técnica<select className={input} value={l.fichaId} onChange={e=>editar(i,{fichaId:e.target.value})}><option value="">Pendente</option>{fichas.filter(f=>f.insumos.length>0&&f.insumos.every(i=>i.unidadeBase==="g")).map(f=><option key={f.id} value={f.id}>{f.nome}</option>)}</select></label>
            <label>Percentual de porções (%)<input className={input} inputMode="decimal" value={l.percentual} placeholder="Pendente" onChange={e=>editar(i,{percentual:e.target.value})}/></label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2"><small>Origem: <span className="break-all">{l.fonte}</span>
            {consumoImportado(l.fator,l.unidade).gramas!=null && <b> · {consumoImportado(l.fator,l.unidade).gramas?.toLocaleString("pt-BR")} g por pessoa</b>}
          </small><button type="button" className={botao} onClick={()=>{setSelecao(new Set());setLinhas(ls=>ls.filter((_,j)=>i!==j));setConfirmar(false);}}>Remover prato</button></div>
        </div>)}</div>
        <label className="flex gap-2"><input type="checkbox" checked={substituir} onChange={e=>{setSubstituir(e.target.checked);setConfirmar(false);}}/> Substituir apenas rascunhos não ativos da agenda. Cardápios em uso, históricos e modelos ficam protegidos.</label>
        <label className="flex gap-2"><input type="checkbox" checked={confirmar} onChange={e=>setConfirmar(e.target.checked)}/> Conferi datas, serviços, pratos e pendências.</label>
        <button type="button" className={primario} disabled={!confirmar||!linhas.length} onClick={()=>void gravar()}>Salvar cardápios como rascunho</button>
      </>}
      </fieldset>
      {ocupado&&<p role="status">Processando, aguarde…</p>}
      {erro&&<p role="alert" className="rounded border border-red-500 p-2 text-red-700 dark:text-red-300">{erro}</p>}
    </DialogContent>
  </Dialog>;
}
