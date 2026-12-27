import { numeroBR as num, precoKg, pesoCatalogo } from "./preco-kg";
import { diasModelo } from "./AdicionarItem";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { listarInsumos, listarFichas, mensagemDoErro, type AbAuth, type InsumoCatalogo, type FichaTecnica } from "@/lib/ab/client";
import { abFetch, formatarMoeda } from "@/lib/ab/http";

export type AlvoItem = { previsao?: { servico: string; base: number | null }; matrizId: string; matrizItemId: string; item: string; referencia?: { fator: number | null; unidade: string } };
type Linha = { diaSemana: number | null; id: string; updatedAt: string; comprado: boolean; insumoId: string | null; fichaId: string | null;
  quantidadePorPax: string | null; medida: string | null; porcentagem: string | null };
type Ficha = FichaTecnica & { status?: string };
const vazio = (nome = "") => ({ id: "", nome, unidade: "kg", preco: undefined as string | undefined, original: null as number | null, kg: "", kgOriginal:"", quantidade: "", atualizar: false });
type Produto = ReturnType<typeof vazio>;
const campo = "mt-1 block w-full min-w-0 rounded-md border bg-background p-2 text-sm";
const decimal = (n: number) => n.toLocaleString("pt-BR", { useGrouping: false, maximumFractionDigits: 4 });
const deCatalogo = (s: InsumoCatalogo): Produto => ({ ...vazio(s.nome), id: s.id, unidade: s.unidade,
  original:s.precoUnitario == null ? null : Number(s.precoUnitario), kg:pesoCatalogo(s), kgOriginal:pesoCatalogo(s) });
function fator(u: string) {
  const unidade = u.trim().toLowerCase();
  if (["kg","quilo","quilos","l","lt","litro","litros"].includes(unidade)) return 1000;
  return ["g","gr","grama","gramas","ml","un","unid","und","unidade","unidades","porcao","porção","fatia","inteira"].includes(unidade) ? 1 : NaN;
}
function medidaDe(u: string) {
  if (/^(kg|quilos?)$/i.test(u)) return "kg";
  if (/^(g|gr|gramas?)$/i.test(u)) return "g";
  if (/^(ml|l|lt|litros?)$/i.test(u)) return "litro";
  return "unidade";
}

function escalaKG(u: string) { return medidaDe(u.trim()) === "g" ? 1000 : 1; }
function unidadeTela(u: string) { return ["g","kg"].includes(medidaDe(u.trim())) ? "kg" : u; }

export function medidasDoItem(p: Pick<Produto, "unidade" | "quantidade" | "preco"> & Partial<Produto>) {
  const convertido = precoKg(p.unidade,p.kg ?? "",p.original ?? null,p.preco);
  return { ...convertido, quantidade: num(p.quantidade) * escalaKG(p.unidade) };
}

export function projetarServico(base: number | null | undefined, porPessoa: string, custo: number) {
  const fatorPessoa = num(porPessoa);
  if (base == null || !Number.isFinite(base) || base < 0 || !Number.isFinite(fatorPessoa) || fatorPessoa <= 0) return null;
  const quantidade = base * fatorPessoa;
  return { quantidade, valor: Number.isFinite(custo) && custo > 0 ? quantidade * custo : null };
}

export default function EditorItemCardapio({ auth, alvo, fechar, salvo }: {
  auth: AbAuth; alvo: AlvoItem; fechar: () => void; salvo: (excluido?: boolean) => void;
}) {
  const rota = "/cardapios/matrizes/" + encodeURIComponent(alvo.matrizId);
  const [confirmar, setConfirmar] = useState(false);
  const [linha, setLinha] = useState<Linha>();
  const [catalogo, setCatalogo] = useState<InsumoCatalogo[]>([]);
  const [fichas, setFichas] = useState<Ficha[]>([]);
  const [compra, setCompra] = useState(false);
  const [produto, setProduto] = useState(vazio(alvo.item));
  const [medida, setMedida] = useState("kg");
  const [porPessoa, setPorPessoa] = useState("");
  const [id, setId] = useState("");
  const [nome, setNome] = useState(alvo.item);
  const [peso, setPeso] = useState("");
  const [lote, setLote] = useState("");
  const rende = lote.trim() || "1";
  const [preparo, setPreparo] = useState("");
  const [precos, setPrecos] = useState<Record<string, Produto>>({});
  const [ingredientes, setIngredientes] = useState([vazio()]);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    let ativo = true;
    void Promise.all([abFetch<{itens: Linha[]}>(auth, rota), listarInsumos(auth), listarFichas(auth)])
      .then(([modelo, insumos, receitas]) => {
        if (!ativo) return;
        const item = modelo.itens.find(i => i.id === alvo.matrizItemId);
        if (!item) throw new Error("Item indisponível. Atualize a página.");
        setLinha(item);
        setCatalogo(insumos);
        setFichas(receitas);
        setCompra(item.comprado);
        const s = insumos.find(i => i.id === item.insumoId);
        if (s) setProduto(deCatalogo(s));
        if (item.comprado) setMedida(item.medida && ["kg","g","unidade","litro"].includes(item.medida) ? item.medida : medidaDe(s?.unidade ?? ""));
        if (item.quantidadePorPax && (item.comprado || ["porcao","unidade","fatia"].includes(item.medida ?? ""))) setPorPessoa(decimal(Number(item.quantidadePorPax)));
        if (!item.comprado && !item.quantidadePorPax && !item.porcentagem) setPorPessoa("1");
        setId(item.fichaId ?? "");
      }).catch(e => { if (ativo) setErro(mensagemDoErro(e)); });
    return () => { ativo = false; };
  }, [auth, rota, alvo.matrizItemId]);
  const ficha = fichas.find(f => f.id === id);
  function anterior(p: Produto) {
    const valor = catalogo.find(s => s.id === p.id)?.precoUnitario;
    return valor == null ? null : Number(valor);
  }
  function mudou(p: Produto) {
    return anterior(p) !== medidasDoItem(p).preco || p.kg !== p.kgOriginal;
  }
  function precoCampo(p: Produto, alterar:(v:Produto)=>void) {
    const v = medidasDoItem(p);
    return <>
      {v.ref && <label>Kg por {v.ref}<input className={campo} required={compra || !id || !!precos[p.id]} inputMode="decimal"
        placeholder="Peso líquido em kg" value={p.kg}
        onChange={e=>alterar({...p,kg:e.target.value,atualizar:false})}/></label>}
      <label>Preço por kg (R$)<input className={campo} inputMode="decimal" required={compra || !id || !!precos[p.id]} disabled={!v.valido}
        value={v.texto} placeholder={v.valido?"0,00":"Informe o peso"}
        onChange={e=>alterar({...p,preco:e.target.value,atualizar:false})}/></label>
      {v.ref && !v.valido && <small>Informe o peso de uma {v.ref==="litro"?"medida de 1 litro":"unidade"} para calcular R$/kg.</small>}
      {v.erro && <small role="alert">Confira o preço e o peso. A conversão deve preservar o preço no catálogo.</small>}
    </>;
  }
  function dados(p: Produto) {
    const v = medidasDoItem(p);
    return { id: p.id || null, nome: p.nome.trim(), unidade: p.unidade, anterior: anterior(p), atualizar: p.atualizar, preco: v.preco, ...(v.ref ? {kgReferencia:v.kg,kgAnterior:p.kgOriginal ? num(p.kgOriginal) : null} : {}) };
  }
  function campos(p: Produto, alterar: (valor: Produto) => void, ingrediente: boolean) {
    return <div className="grid min-w-0 gap-2 sm:grid-cols-2">
      <label className="sm:col-span-2">{ingrediente ? "Insumo" : "Produto comprado"}
        <select className={campo} value={p.id} onChange={e => {
          const s = catalogo.find(i => i.id === e.target.value);
          const novo = s ? deCatalogo(s) : vazio(ingrediente ? "" : alvo.item);
          alterar(novo);
          if (!ingrediente) { setMedida(medidaDe(novo.unidade)); setPorPessoa(""); }
        }}>
          <option value="">Cadastrar no catálogo</option>
          {catalogo.map(s => <option key={s.id} value={s.id}>{s.nome} · {unidadeTela(s.unidade)}</option>)}
        </select>
      </label>
      {!p.id && <>
        <label>Nome<input className={campo} required maxLength={120} value={p.nome} onChange={e => alterar({...p, nome:e.target.value})}/></label>
        <label>Medida de consumo<select className={campo} value={p.unidade} onChange={e => {
          alterar({...p, unidade:e.target.value, preco:undefined, kg:"", quantidade:""});
          if (!ingrediente) { setMedida(medidaDe(e.target.value)); setPorPessoa(""); }
        }}>{["kg","un","l","ml"].map(u => <option key={u}>{u}</option>)}</select></label>
      </>}
      {precoCampo(p, alterar)}
      {ingrediente && <label>Quantidade por porção ({unidadeTela(p.unidade)})<input placeholder={unidadeTela(p.unidade)==="kg" ? "0,150 para 150 g" : undefined} required inputMode="decimal" className={campo} value={p.quantidade} onChange={e => alterar({...p, quantidade:e.target.value})}/></label>}
      {ingrediente && unidadeTela(p.unidade)==="kg" && num(p.quantidade)>0 &&
        <small className="sm:col-span-2">{decimal(num(p.quantidade)*1000)} g por porção</small>}
      {p.id && mudou(p) && <label className="sm:col-span-2"><input type="checkbox" required checked={p.atualizar}
        onChange={e => alterar({...p, atualizar:e.target.checked})}/> Atualizar o cadastro para todos os pratos que usam este item</label>}
    </div>;
  }
  const custos = ficha?.insumos.map(i => {
    const s = catalogo.find(p => p.id === i.insumoId);
    const unidade = medidaDe(s?.unidade ?? "");
    const base = unidade === "litro" ? "ml" : unidade === "unidade" ? "un" : "g";
    const preco = s && precos[s.id] ? medidasDoItem(precos[s.id]!).preco : Number(s?.precoUnitario);
    return !s || base !== i.unidadeBase || !(preco > 0) ? NaN :
      Number(i.quantidadePorPorcao) * Number(i.fatorCorrecao) * preco / fator(s.unidade);
  }) ?? [];
  const totais = ingredientes.map(i => { const v=medidasDoItem(i); return v.preco * v.quantidade; });
  const soma = (valores: number[]) => valores.length && valores.every(v => Number.isFinite(v) && v > 0) ? valores.reduce((a,b) => a+b,0) : NaN;
  const valor = (n: number) => Number.isFinite(n) && n > 0 ? formatarMoeda(n) : "A conferir";
  const unitario = compra ? medidasDoItem(produto).preco * fator(medida) / fator(produto.unidade) : id ? soma(custos) : soma(totais);
  const projecao = projetarServico(alvo.previsao?.base, porPessoa, unitario);
  function consumoServico(qtd: number, unidade: string) {
    if (!projecao || !(qtd > 0) || !Number.isFinite(qtd)) return null;
    return <span>Para o serviço · {decimal(qtd * projecao.quantidade)} {unidade}</span>;
  }
  async function salvar() {
    if (!linha || ocupado) return;
    setOcupado(true);
    setErro("");
    try {
      const revisar = compra ? [produto] : id ? Object.values(precos) : ingredientes;
      for (const p of revisar) {
        if (!medidasDoItem(p).valido || !Number.isFinite(medidasDoItem(p).preco)) throw new Error("Confira o peso e o preço por kg de " + p.nome + ".");
      }
      if (!compra && !id && peso.trim() && !(num(peso) > 0)) throw new Error("Informe o peso em kg ou deixe em branco.");
      if (!compra && !id && ingredientes.some(p => !(num(p.quantidade) > 0))) throw new Error("Informe a quantidade positiva de cada insumo por porção.");
      const origem = compra ? { tipo:"comprado", produto:dados(produto), medida } : id ? { tipo:"ficha", id, precos:Object.values(precos).filter(p => mudou(p)).map(dados) } :
        { tipo:"nova", nome, peso:peso.trim() ? Number((num(peso)*1000).toFixed(6)) : null, rendimento:num(rende), preparo, validar:true,
          ingredientes:ingredientes.map(p => ({ produto:dados(p), quantidade:medidasDoItem(p).quantidade * num(rende) })) };
      await abFetch(auth, rota + "/itens/" + encodeURIComponent(linha.id) + "/custo", {
        method:"PUT", body:JSON.stringify({ versao:linha.updatedAt, porPessoa:num(porPessoa), origem }),
      });
      salvo();
    } catch (e) { setErro(mensagemDoErro(e)); setOcupado(false); }
  }
  async function excluir() {
    if (!linha || ocupado) return;
    setOcupado(true); setErro("");
    try {
      await abFetch(auth, rota + "/itens/" + encodeURIComponent(linha.id), { method:"DELETE" });
      salvo(true);
    } catch(e) { setErro(mensagemDoErro(e)); setOcupado(false); }
  }
  return <Dialog open onOpenChange={aberto => { if (!aberto && !ocupado) fechar(); }}>
    <DialogContent className="no-print max-h-[92dvh] overflow-y-auto sm:max-w-xl print:hidden">
      <DialogTitle>{alvo.item}</DialogTitle>
      <DialogDescription>Modelo semanal · aplica-se às datas que usam o modelo. Cardápios já salvos mantêm suas fichas.
        {linha?.porcentagem != null && " A quantidade por pessoa substituirá o rateio."}</DialogDescription>
      {!linha && !erro && <p>Carregando…</p>}
      {linha && (confirmar ? <div className="space-y-3 rounded-lg border p-3 text-sm">
        <p>Excluir <strong>{alvo.item}</strong> do modelo semanal ({diasModelo[linha.diaSemana ?? 0]})? A receita, os insumos e os cardápios já gravados para uma data serão preservados.</p>
        <div className="flex justify-end gap-3">
          <button type="button" disabled={ocupado} onClick={()=>{setConfirmar(false); setErro("");}}>Manter item</button>
          <button type="button" disabled={ocupado} className="rounded-md bg-destructive px-3 py-2 text-destructive-foreground" onClick={excluir}>Confirmar exclusão</button>
        </div>
      </div> : <button type="button" className="justify-self-start text-sm font-semibold text-destructive" disabled={ocupado} onClick={()=>{setErro(""); setConfirmar(true);}}>Excluir item</button>)}
      {linha && <form hidden={confirmar} className="space-y-3 text-sm" onSubmit={e => { e.preventDefault(); void salvar(); }}>
        <fieldset disabled={ocupado} className="min-w-0 space-y-3">
          <div className="flex gap-2">{[true,false].map(c => <button type="button" key={String(c)} aria-pressed={compra===c}
            className={"flex-1 rounded-md border p-2 " + (compra===c ? "bg-primary text-primary-foreground" : "")}
            onClick={() => { if (compra!==c) { setCompra(c); setPorPessoa(c ? "" : "1"); setErro(""); } }}>{c ? "Comprado" : "Produzido aqui"}</button>)}</div>
          {compra ? campos(produto,setProduto,false) : <>
            <label className="block">Receita<select className={campo} value={id} onChange={e => { setId(e.target.value); setPrecos({}); }}>
              <option value="">Criar receita</option>
              {fichas.filter(f => f.id===id || (f.ativo && f.status==="validada")).map(f => <option key={f.id} value={f.id}>{f.nome}</option>)}
            </select></label>
            {ficha ? <div className="rounded-md bg-muted p-3">
              <strong>Insumos por porção</strong>
              {ficha.insumos.map((i,k) => {
                const atual = catalogo.find(s => s.id===i.insumoId);
                const p = atual ? precos[atual.id] ?? deCatalogo(atual) : null;
                return <div key={i.id} className="my-2 border-t pt-2">
                  <p>{i.insumoNome} · {decimal(Number(i.quantidadePorPorcao)*Number(i.fatorCorrecao)/escalaKG(i.unidadeBase))} {unidadeTela(i.unidadeBase)} · {valor(custos[k] ?? NaN)}</p>
                  {consumoServico(Number(i.quantidadePorPorcao)*Number(i.fatorCorrecao)/escalaKG(i.unidadeBase), unidadeTela(i.unidadeBase))}
                  {p ? precoCampo(p,v=>setPrecos({...precos,[p.id]:v})) : <p>Vincule o insumo ao catálogo na ficha técnica.</p>}
                  {p && precos[p.id] && mudou(p) && <label><input type="checkbox" required checked={p.atualizar}
                    onChange={e => setPrecos({...precos,[p.id]:{...p,atualizar:e.target.checked}})}/> Atualizar o cadastro para todos os pratos que usam este insumo</label>}
                </div>;
              })}
              <p className="mt-2 whitespace-pre-line">{ficha.modoPreparo}</p>
              {ficha.status!=="validada" && <p>Valide a ficha antes de vincular ou escolha outra receita.</p>}
            </div> : <>
              <details className="rounded-md border p-2">
                <summary className="cursor-pointer">Ajustar nome, rendimento ou peso final</summary>
              <label className="block">Nome da receita<input className={campo} required minLength={2} maxLength={120} value={nome} onChange={e => setNome(e.target.value)}/></label>
              <div className="grid grid-cols-2 gap-2">
                <label>Rendimento (opcional)<input className={campo} type="number" min="1" max="100000" placeholder="Base de 1 porção" value={lote} onChange={e => setLote(e.target.value)}/></label>
                <label>Peso servido por porção (kg, opcional)<input className={campo} inputMode="decimal" value={peso} onChange={e => setPeso(e.target.value)}/></label>
              </div>
              </details>
              <p className="font-medium">Insumos por porção</p>
              {ingredientes.map((p,k) => <div className="space-y-2 rounded-md border p-3" key={k}>
                {campos(p, v => setIngredientes(ingredientes.map((a,j) => k===j ? v : a)),true)}
                <div className="flex flex-wrap justify-between gap-2">
                  {consumoServico(num(p.quantidade),unidadeTela(p.unidade))}
                  {ingredientes.length > 1 && <span>{valor(totais[k] ?? NaN)} por porção</span>}
                  <button type="button" className="text-destructive" onClick={() => setIngredientes(ingredientes.filter((_,j) => j!==k))}>Excluir insumo</button></div>
              </div>)}
              <button type="button" className="font-semibold text-primary" onClick={() => setIngredientes([...ingredientes,vazio()])}>+ Adicionar insumo</button>
              <label className="block">Modo de preparo<textarea className={campo} required value={preparo} onChange={e => setPreparo(e.target.value)}/></label>
              <label><input type="checkbox" required/> Conferi os insumos por porção e o preparo. Validar a receita.</label>
              {num(rende)>1 && <p>Custo de {rende} porções · {valor(soma(totais)*num(rende))}</p>}
            </>}
          </>}
          <div className="flex items-end gap-2">
            <label className="flex-1">{compra ? "Quantidade" : "Porções"} por pessoa da base<input required className={campo} inputMode="decimal" value={porPessoa} onChange={e => setPorPessoa(e.target.value)}/></label>
            {compra && <label>Medida<select className={campo} value={medida} onChange={e => { setMedida(e.target.value); setPorPessoa(""); }}>
              {(["g","kg"].includes(medidaDe(produto.unidade)) ? ["g","kg"] : [medidaDe(produto.unidade)]).map(u => <option key={u}>{u}</option>)}
            </select></label>}
          </div>
          {alvo.referencia?.fator != null && (["unidade","ovos","un"].includes(alvo.referencia.unidade) ? !compra || medida==="unidade" : compra && alvo.referencia.unidade===medida) &&
            <button type="button" className="underline" onClick={() => setPorPessoa(decimal(alvo.referencia!.fator!))}>Usar referência do café · {decimal(alvo.referencia.fator)} {alvo.referencia.unidade}</button>}
          <div className="rounded-md bg-muted p-3 space-y-1" aria-live="polite">
            {!compra && <p>Custo por porção · {valor(unitario)}</p>}
            {alvo.previsao && <p>{alvo.previsao.servico} · {projecao
              ? decimal(projecao.quantidade) + " " + (compra ? medida : "porções")
              : alvo.previsao.base == null ? "Sem previsão" : "Confira a quantidade por pessoa"}</p>}
            {projecao && <p className="font-semibold">Custo previsto · {projecao.valor == null ? "A conferir" : formatarMoeda(projecao.valor)}</p>}
          </div>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={fechar}>Cancelar</button>
            <button className="rounded-md bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50" disabled={!compra && (id ? ficha?.status!=="validada" : !ingredientes.length)}>Salvar no modelo semanal</button>
          </div>
        </fieldset>
      </form>}
      {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
    </DialogContent>
  </Dialog>;
}
