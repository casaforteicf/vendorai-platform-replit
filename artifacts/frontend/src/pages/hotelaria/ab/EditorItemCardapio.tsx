import { diasModelo } from "./AdicionarItem";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { listarInsumos, listarFichas, mensagemDoErro, type AbAuth, type InsumoCatalogo, type FichaTecnica } from "@/lib/ab/client";
import { abFetch, formatarMoeda } from "@/lib/ab/http";

export type AlvoItem = { matrizId: string; matrizItemId: string; item: string; referencia?: { fator: number | null; unidade: string } };
type Linha = { diaSemana: number | null; id: string; updatedAt: string; comprado: boolean; insumoId: string | null; fichaId: string | null;
  quantidadePorPax: string | null; medida: string | null; porcentagem: string | null };
type Ficha = FichaTecnica & { status?: string };
const vazio = (nome = "") => ({ id: "", nome, unidade: "un", preco: "", quantidade: "", atualizar: false });
type Produto = ReturnType<typeof vazio>;
const campo = "mt-1 block w-full min-w-0 rounded-md border bg-background p-2 text-sm";
const num = (v: string) => /^\d+(?:[.,]\d+)?$/.test(v.trim()) ? Number(v.trim().replace(",", ".")) : NaN;
const decimal = (n: number) => n.toLocaleString("pt-BR", { useGrouping: false, maximumFractionDigits: 4 });
const deCatalogo = (s: InsumoCatalogo): Produto => ({ ...vazio(s.nome), id: s.id, unidade: s.unidade,
  preco: s.precoUnitario == null ? "" : decimal(Number(s.precoUnitario)) });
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
  const [medida, setMedida] = useState("unidade");
  const [porPessoa, setPorPessoa] = useState("");
  const [id, setId] = useState("");
  const [nome, setNome] = useState(alvo.item);
  const [peso, setPeso] = useState("");
  const [rende, setRende] = useState("");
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
        setId(item.fichaId ?? "");
      }).catch(e => { if (ativo) setErro(mensagemDoErro(e)); });
    return () => { ativo = false; };
  }, [auth, rota, alvo.matrizItemId]);
  const ficha = fichas.find(f => f.id === id);
  function anterior(p: Produto) {
    const valor = catalogo.find(s => s.id === p.id)?.precoUnitario;
    return valor == null ? null : Number(valor);
  }
  function dados(p: Produto) {
    return { id: p.id || null, nome: p.nome.trim(), unidade: p.unidade, anterior: anterior(p), atualizar: p.atualizar, preco: num(p.preco) };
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
          {catalogo.map(s => <option key={s.id} value={s.id}>{s.nome} · {s.unidade}</option>)}
        </select>
      </label>
      {!p.id && <>
        <label>Nome<input className={campo} required maxLength={120} value={p.nome} onChange={e => alterar({...p, nome:e.target.value})}/></label>
        <label>Unidade de preço<select className={campo} value={p.unidade} onChange={e => {
          alterar({...p, unidade:e.target.value, preco:"", quantidade:""});
          if (!ingrediente) { setMedida(medidaDe(e.target.value)); setPorPessoa(""); }
        }}>{["un","kg","g","l","ml"].map(u => <option key={u}>{u}</option>)}</select></label>
      </>}
      <label>Preço por {p.unidade} (R$)<input className={campo} inputMode="decimal" required value={p.preco}
        onChange={e => alterar({...p, preco:e.target.value, atualizar:false})}/></label>
      {ingrediente && <label>Quantidade na receita ({p.unidade})<input required inputMode="decimal" className={campo} value={p.quantidade} onChange={e => alterar({...p, quantidade:e.target.value})}/></label>}
      {p.id && anterior(p) !== num(p.preco) && <label className="sm:col-span-2"><input type="checkbox" required checked={p.atualizar}
        onChange={e => alterar({...p, atualizar:e.target.checked})}/> Atualizar o preço no catálogo para todos os pratos que usam este item</label>}
    </div>;
  }
  const custos = ficha?.insumos.map(i => {
    const s = catalogo.find(p => p.id === i.insumoId);
    const unidade = medidaDe(s?.unidade ?? "");
    const base = unidade === "litro" ? "ml" : unidade === "unidade" ? "un" : "g";
    const preco = s && precos[s.id] ? num(precos[s.id]!.preco) : Number(s?.precoUnitario);
    return !s || base !== i.unidadeBase || !(preco > 0) ? NaN :
      Number(i.quantidadePorPorcao) * Number(i.fatorCorrecao) * preco / fator(s.unidade);
  }) ?? [];
  const totais = ingredientes.map(i => num(i.preco) * num(i.quantidade));
  const soma = (valores: number[]) => valores.length && valores.every(v => Number.isFinite(v) && v > 0) ? valores.reduce((a,b) => a+b,0) : NaN;
  const valor = (n: number) => Number.isFinite(n) && n > 0 ? formatarMoeda(n) : "A conferir";
  const unitario = compra ? num(produto.preco) * fator(medida) / fator(produto.unidade) : id ? soma(custos) : soma(totais) / num(rende);
  async function salvar() {
    if (!linha || ocupado) return;
    setOcupado(true);
    setErro("");
    try {
      const origem = compra ? { tipo:"comprado", produto:dados(produto), medida } : id ? { tipo:"ficha", id, precos:Object.values(precos).filter(p => anterior(p)!==num(p.preco)).map(dados) } :
        { tipo:"nova", nome, peso:num(peso), rendimento:num(rende), preparo, validar:true,
          ingredientes:ingredientes.map(p => ({ produto:dados(p), quantidade:num(p.quantidade) })) };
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
      <DialogDescription>Altera este item no modelo semanal e nas datas que usam o modelo. A quantidade por pessoa substitui o rateio anterior. Cardápios já gravados para uma data mantêm suas próprias fichas.</DialogDescription>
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
            onClick={() => { if (compra!==c) { setCompra(c); setPorPessoa(""); setErro(""); } }}>{c ? "Comprado" : "Produzido aqui"}</button>)}</div>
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
                  <p>{i.insumoNome} · {decimal(Number(i.quantidadePorPorcao)*Number(i.fatorCorrecao))} {i.unidadeBase} · {valor(custos[k] ?? NaN)}</p>
                  {p ? <label>Preço por {p.unidade} (R$)<input inputMode="decimal" className={campo} value={p.preco}
                    onChange={e => setPrecos({...precos,[p.id]:{...p,preco:e.target.value,atualizar:false}})}/></label> : <p>Vincule o insumo ao catálogo na ficha técnica.</p>}
                  {p && precos[p.id] && anterior(p)!==num(p.preco) && <label><input type="checkbox" required checked={p.atualizar}
                    onChange={e => setPrecos({...precos,[p.id]:{...p,atualizar:e.target.checked}})}/> Atualizar o preço para todos os pratos que usam este insumo</label>}
                </div>;
              })}
              <p className="mt-2 whitespace-pre-line">{ficha.modoPreparo}</p>
              {ficha.status!=="validada" && <p>Valide a ficha antes de vincular ou escolha outra receita.</p>}
            </div> : <>
              <label className="block">Nome da receita<input className={campo} required minLength={2} maxLength={120} value={nome} onChange={e => setNome(e.target.value)}/></label>
              <div className="grid grid-cols-2 gap-2">
                <label>Rendimento (porções)<input className={campo} required type="number" min="2" value={rende} onChange={e => setRende(e.target.value)}/></label>
                <label>Peso por porção (g)<input className={campo} required inputMode="decimal" value={peso} onChange={e => setPeso(e.target.value)}/></label>
              </div>
              {ingredientes.map((p,k) => <div className="space-y-2 rounded-md border p-3" key={k}>
                {campos(p, v => setIngredientes(ingredientes.map((a,j) => k===j ? v : a)),true)}
                <div className="flex justify-between"><span>{valor(totais[k] ?? NaN)}</span>
                  <button type="button" className="text-destructive" onClick={() => setIngredientes(ingredientes.filter((_,j) => j!==k))}>Excluir insumo</button></div>
              </div>)}
              <button type="button" className="font-semibold text-primary" onClick={() => setIngredientes([...ingredientes,vazio()])}>+ Adicionar insumo</button>
              <label className="block">Modo de preparo<textarea className={campo} required value={preparo} onChange={e => setPreparo(e.target.value)}/></label>
              <label><input type="checkbox" required/> Conferi os insumos, o preparo e o rendimento. Validar a receita.</label>
              <p>Custo da receita inteira · {valor(soma(totais))}</p>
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
          <div className="rounded-md bg-muted p-3">Custo por {compra ? medida : "porção"} · {valor(unitario)}<br/>Por pessoa da base · {valor(unitario*num(porPessoa))}</div>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={fechar}>Cancelar</button>
            <button className="rounded-md bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50" disabled={!compra && (id ? ficha?.status!=="validada" : !ingredientes.length)}>Salvar item</button>
          </div>
        </fieldset>
      </form>}
      {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
    </DialogContent>
  </Dialog>;
}
