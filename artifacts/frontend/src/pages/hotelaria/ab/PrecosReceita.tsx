import { useEffect, useState } from "react";
import { listarInsumos, type AbAuth, type FichaTecnica, type FichaInsumo, type InsumoCatalogo } from "@/lib/ab/client";
import { abFetch, formatarMoeda, mensagemApi } from "@/lib/ab/http";

const normal = (s:string) => s.trim().toLowerCase();
const familia: Record<string,string[]> = {
  g:["kg","quilo","quilos","g","gr","grama","gramas"],
  ml:["l","lt","litro","litros","ml"],
  un:["un","und","unid","unidade","unidades","fatia","fatias","porcao","porcoes","inteira"],
};

export function linhaPreco(i:FichaInsumo, catalogo:InsumoCatalogo[], entrada?:string) {
  const opcoes = catalogo.filter(s => i.insumoId ? s.id === i.insumoId : normal(s.nome) === normal(i.insumoNome));
  const produto = opcoes[0];
  const medida = i.unidadeBase === "g" ? "kg" : i.unidadeBase === "ml" ? "l" : "un";
  const unidade = produto?.unidade ?? medida;
  const u = normal(unidade).normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  const bloqueado = (!!i.insumoId && !produto) || opcoes.length > 1 || !familia[i.unidadeBase]?.includes(u);
  const escala = ["g","gr","grama","gramas","ml"].includes(u) ? 1000 : 1;
  const anterior = produto?.precoUnitario == null ? null : Number(produto.precoUnitario);
  const texto = entrada ?? (anterior == null ? "" : Number((anterior*escala).toFixed(4)).toString().replace(".",","));
  const digitado = /^\d+(?:[.,]\d{1,4})?$/.test(texto.trim()) ? Number(texto.replace(",",".")) : NaN;
  const preco = Number((digitado / escala).toFixed(4));
  const mudou = entrada != null && !(texto === "" && anterior == null) &&
    (!i.insumoId || anterior !== preco || Math.abs(digitado - preco*escala) > 1e-7 || !Number.isFinite(digitado));
  const erro = mudou && (!(preco > 0) || preco > 1e8 || Math.abs(digitado - preco*escala) > 1e-7);
  const quantidade = Number(i.quantidadePorPorcao) * Number(i.fatorCorrecao ?? 1);
  const custo = bloqueado || erro || !(quantidade > 0) || (!i.insumoId && !mudou) || !Number.isFinite(preco)
    ? null : quantidade * digitado / (medida === "un" ? 1 : 1000);
  return { i, medida, texto, bloqueado, mudou, erro, custo, escala,
    payload:{linha:i.id,produto:produto?.id ?? null,unidade,anterior,preco} };
}

export function PrecosReceita({auth,ficha,porcoes,salvo,ocupado,setOcupado,cancelar}:{
  auth:AbAuth; ficha:FichaTecnica; porcoes:number|null; salvo:()=>void;
  ocupado:boolean; setOcupado:(v:boolean)=>void; cancelar:()=>void;
}) {
  const [lista,setLista] = useState<InsumoCatalogo[]|null>(null);
  const [valores,setValores] = useState<Record<string,string>>({});
  const [erro,setErro] = useState("");
  const [confirmado,confirmar] = useState(false);
  useEffect(() => {
    let ativo = true;
    void listarInsumos(auth).then(r => {if (ativo) setLista(r);}).catch(e => {if (ativo) setErro(mensagemApi(e));});
    return () => {ativo=false;};
  },[auth]);
  const linhas = ficha.insumos.map(i => linhaPreco(i,lista ?? [],valores[i.id]));
  const alteradas = linhas.filter(l => l.mudou && !l.bloqueado);
  const parcial = linhas.some(l => l.custo == null);
  const total = linhas.reduce((s,l) => s + (l.custo ?? 0),0);
  const mostrar = (n:number|null) => n != null && linhas.some(l=>l.custo != null)
    ? formatarMoeda(total*n) + (parcial ? " · parcial" : "") : "Não apurado";
  const pode = !!lista && confirmado && !ocupado && alteradas.length > 0 && !alteradas.some(l => l.erro);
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
      {linhas.map(l => <div key={l.i.id} className="grid grid-cols-[1fr_8rem] items-center gap-2 border-b pb-2">
        <div><strong>{l.i.insumoNome}</strong>
          <p>{l.custo == null || porcoes == null ? "—" : formatarMoeda(l.custo*porcoes) + " no serviço"}</p>
          {!l.i.insumoId && !l.bloqueado && <small>{l.payload.produto ? "Vincular ao catálogo ao informar o preço" : "Cadastrar ao informar o preço"}</small>}
        </div>
        {l.bloqueado ? <span>Confira o vínculo e a unidade na ficha.</span> :
          <label>R$ / {l.medida}<input className="block w-full rounded border bg-background p-2" inputMode="decimal"
            aria-label={"Preço de "+l.i.insumoNome+" por "+l.medida} placeholder="Sem preço" disabled={ocupado}
            value={l.texto} onChange={e=>{setValores({...valores,[l.i.id]:e.target.value}); confirmar(false);}}/>
            {l.erro && <small role="alert">Use um valor positivo com até {l.escala===1000 ? "1 casa decimal" : "4 casas decimais"}.</small>}
          </label>}
      </div>)}
      <div aria-live="polite" className="rounded bg-muted p-3">
        {parcial && <p className="mb-1 text-sm font-medium">Custo parcial. Confira {linhas.filter(l => l.custo == null).map(l => l.i.insumoNome).join(", ")}.</p>}
        Por porção · {mostrar(1)}<br/>Receita · {mostrar(Number(ficha.rendimentoPorcoes) || null)}<br/>
        <strong>Serviço · {mostrar(porcoes)}</strong>
      </div>
      <label className="block"><input type="checkbox" checked={confirmado} disabled={ocupado}
        onChange={e=>confirmar(e.target.checked)}/> Atualizar o catálogo e os demais pratos que usam estes insumos</label>
    </>}
    {erro && <p role="alert">{erro}</p>}
    <div className="flex justify-end gap-3">
      <button type="button" disabled={ocupado} onClick={cancelar}>Cancelar</button>
      <button type="button" className="rounded bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
        disabled={!pode} onClick={salvar}>{ocupado ? "Salvando…" : "Salvar custos"}</button>
    </div>
  </section>;
}
