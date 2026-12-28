import { useEffect, useRef, useState } from "react";
import { precoKg } from "./preco-kg";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { botaoClass, botaoPrimarioClass, Campo, inputClass } from "@/components/ab/AbPage";
import { criarFicha, listarCardapios, listarInsumos, mensagemDoErro, type AbAuth, type Cardapio,
  type CardapioServico, type FichaTecnica, type InsumoCatalogo } from "@/lib/ab/client";

const normalizar = (s: string) => s.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export function buscarPratos<T extends Pick<FichaTecnica,"nome"|"id"|"ativo">>(fichas:T[], ids:string[], busca:string) {
  const usados = new Set(ids);
  const termo = normalizar(busca);
  return fichas.filter(f => f.ativo && !usados.has(f.id) && normalizar(f.nome).includes(termo));
}

export function precoPorKg(item:InsumoCatalogo) {
  const valor=Number(item.precoUnitario);
  if (!(valor>0) || !Number.isFinite(valor)) return "Preço pendente";
  return "R$ "+precoKg(item.unidade,"",valor).exibido+"/kg";
}

type Ingrediente = { id:string; quantidade:string };
export function receitaPorPorcao(nome:string, preparo:string, itens:Ingrediente[], catalogo:InsumoCatalogo[]) {
  if (!nome.trim() || !itens.length) throw new Error("Informe o nome e pelo menos um ingrediente.");
  const usados = new Set<string>();
  const insumos = itens.map(({id,quantidade},i) => {
    const item = catalogo.find(x=>x.id===id);
    if (!item || !["g","kg"].includes(item.unidade.toLowerCase())) throw new Error("Escolha o ingrediente "+(i+1)+" por peso.");
    if (usados.has(id)) throw new Error("Some as quantidades de "+item.nome+" em uma única linha.");
    usados.add(id);
    const gramas = Number(quantidade.trim().replace(",","."));
    if (!/^\d+(?:[.,]\d{1,3})?$/.test(quantidade.trim()) || !Number.isFinite(gramas) || gramas<=0)
      throw new Error("Informe os gramas por porção de "+item.nome+" com até três casas decimais.");
    return {insumoId:id, insumoNome:item.nome, unidadeBase:"g" as const, quantidadePorPorcao:gramas, fatorCorrecao:1};
  });
  return {nome:nome.trim(), modoPreparo:preparo.trim() || null, rendimentoPorcoes:1, insumos};
}

type Props = { auth:AbAuth; data:string; servico:CardapioServico; fichas:FichaTecnica[]; ids:string[];
  ocupado:boolean; incluir:(f:FichaTecnica)=>void; copiar:(menu:Cardapio)=>void };
export function PratosDoDia({auth,data,servico,fichas,ids,ocupado,incluir,copiar}:Props) {
  const [busca,buscar] = useState("");
  const [modo,abrir] = useState<"criar"|"copiar"|null>(null);
  const [dia,selecionar] = useState("");
  const [menus,listar] = useState<Cardapio[]>([]);
  const [catalogo,carregar] = useState<InsumoCatalogo[]>([]);
  const [nome,renomear] = useState("");
  const [preparo,descrever] = useState("");
  const [itens,editar] = useState<Ingrediente[]>([]);
  const [erro,avisar] = useState("");
  const [espera,aguardar] = useState(false);
  const [gravando,gravar] = useState(false);
  const trava = useRef(false);
  const resultados = buscarPratos(fichas,ids,busca);

  useEffect(()=>{
    if (!modo || (modo==="copiar" && (!dia || dia===data))) return;
    let ativo=true;
    aguardar(true);
    avisar("");
    const pedido = modo==="criar"
      ? listarInsumos(auth).then(xs=>{if(ativo) carregar(xs.filter(x=>["g","kg"].includes(x.unidade.toLowerCase())));})
      : listarCardapios(auth,{data:dia,servico}).then(xs=>{if(ativo) listar(xs.filter(x=>x.ativo && x.data===dia && x.servico===servico && x.itens.length));});
    void pedido.catch(e=>{if(ativo) avisar(mensagemDoErro(e));}).finally(()=>{if(ativo) aguardar(false);});
    return ()=>{ativo=false;};
  },[auth,modo,dia,data,servico]);

  function adicionar(f:FichaTecnica) {
    incluir(f);
    buscar("");
    abrir(null);
  }
  async function criar() {
    if (trava.current || ocupado) return;
    trava.current=true;
    gravar(true);
    try {
      if (fichas.some(f=>normalizar(f.nome)===normalizar(nome))) throw new Error("Essa ficha já existe. Busque pelo nome no cardápio.");
      const ficha=await criarFicha(auth,receitaPorPorcao(nome,preparo,itens,catalogo));
      adicionar(ficha);
    } catch(e) { avisar(e instanceof Error ? e.message : mensagemDoErro(e)); }
    finally { trava.current=false; gravar(false); }
  }
  function fechar() {
    if (trava.current) return;
    if (modo==="criar" && (nome!==busca || preparo || itens.some(i=>i.id || i.quantidade)) && !window.confirm("Descartar a receita em edição?")) return;
    abrir(null);
  }
  return <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
    <div className="flex flex-wrap items-end gap-2">
      <Campo label="Adicionar pratos" className="min-w-0 flex-1 basis-56">
        <input type="search" className={inputClass} placeholder="Buscar prato pelo nome" value={busca} disabled={ocupado} onChange={e=>buscar(e.target.value)}/>
      </Campo>
      <button type="button" className={botaoClass} disabled={ocupado} onClick={()=>{
        renomear(busca); descrever(""); editar([{id:"",quantidade:""}]); carregar([]); avisar(""); aguardar(true); abrir("criar");
      }}>+ Criar prato</button>
      <button type="button" className={botaoClass} disabled={ocupado} onClick={()=>{
        selecionar(""); listar([]); avisar(""); aguardar(false); abrir("copiar");
      }}>Copiar de outra data</button>
    </div>
    <div className="flex max-h-36 flex-wrap gap-2 overflow-y-auto p-1">
      {resultados.map(f=><button key={f.id} type="button" disabled={ocupado} className={botaoClass+" h-auto whitespace-normal text-left"} onClick={()=>adicionar(f)}>+ {f.nome}</button>)}
      {!resultados.length && <p className="text-sm">Nenhum outro prato disponível. Crie um prato ou altere a busca.</p>}
    </div>
    {modo && <Dialog open onOpenChange={v=>{if(!v) fechar();}}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogTitle>{modo==="criar" ? "Criar prato" : "Copiar pratos de outra data"}</DialogTitle>
        <DialogDescription>{modo==="criar" ? "A receita será salva no catálogo para uma porção. Depois, salve o cardápio do dia." : "Escolha o mesmo serviço em outro dia. Os pratos atuais serão mantidos e a origem ficará intacta."}</DialogDescription>
        {modo==="copiar" ? <>
          <Campo label="Data de origem"><input className={inputClass} type="date" value={dia} onChange={e=>{
            selecionar(e.target.value); listar([]); avisar(""); aguardar(!!e.target.value && e.target.value!==data);
          }}/></Campo>
          {dia===data && <p>Escolha outra data.</p>}
          {dia && dia!==data && !espera && !erro && !menus.length && <p>Nenhum cardápio ativo com pratos nesse serviço.</p>}
          {menus.map(menu=>{
            const novos=menu.itens.filter(i=>!ids.includes(i.fichaId));
            const indisponivel=novos.some(i=>!fichas.some(f=>f.id===i.fichaId && f.ativo));
            return <button type="button" className={botaoClass+" h-auto whitespace-normal"} key={menu.id} disabled={ocupado || !novos.length || indisponivel}
              onClick={()=>{copiar(menu);abrir(null);buscar("");}}>{menu.nome} · {indisponivel ? "Ficha indisponível" : novos.length ? "Adicionar "+novos.length+" prato(s)" : "Já incluídos"}</button>;
          })}
        </> : <fieldset className="min-w-0 space-y-3" disabled={gravando || espera}>
          <Campo label="Nome do prato"><input className={inputClass} value={nome} maxLength={120} onChange={e=>renomear(e.target.value)}/></Campo>
          {!espera && !catalogo.length && !erro && <p>Cadastre um insumo em g ou kg no catálogo para criar a receita.</p>}
          {itens.map((item,i)=><div key={i} className="flex flex-wrap items-end gap-2">
            <Campo label={"Ingrediente "+(i+1)} className="min-w-0 flex-1 basis-40">
              <select className={inputClass} value={item.id} onChange={e=>editar(itens.map((v,j)=>i===j?{...v,id:e.target.value}:v))}>
                <option value="">Escolher insumo</option>
                {catalogo.map(x=><option key={x.id} value={x.id} disabled={itens.some((v,j)=>j!==i && v.id===x.id)}>{x.nome} · {precoPorKg(x)}</option>)}
              </select>
            </Campo>
            <Campo label="g por porção" className="w-28"><input className={inputClass} inputMode="decimal" value={item.quantidade} onChange={e=>editar(itens.map((v,j)=>i===j?{...v,quantidade:e.target.value}:v))}/></Campo>
            {itens.length>1 && <button type="button" className={botaoClass} onClick={()=>editar(itens.filter((_,j)=>j!==i))}>Retirar</button>}
          </div>)}
          <button type="button" className={botaoClass} disabled={itens.length>=Math.min(200,catalogo.length)} onClick={()=>editar([...itens,{id:"",quantidade:""}])}>+ Ingrediente</button>
          <Campo label="Modo de preparo (opcional)"><textarea maxLength={20000} className={inputClass} value={preparo} onChange={e=>descrever(e.target.value)}/></Campo>
        </fieldset>}
        {espera && <p role="status">Carregando…</p>}
        {erro && <p role="alert">{erro}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={botaoClass} disabled={gravando} onClick={fechar}>Cancelar</button>
          {modo==="criar" && <button type="button" disabled={ocupado || espera || gravando || !catalogo.length} className={botaoPrimarioClass} onClick={()=>void criar()}>{gravando?"Salvando…":"Salvar receita e adicionar"}</button>}
        </div>
      </DialogContent>
    </Dialog>}
  </div>;
}
