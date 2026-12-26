import { useState } from "react";
import { PrecosReceita } from "./PrecosReceita";
import type { AbAuth } from "@/lib/ab/client";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { FichaTecnica } from "@/lib/ab/client";
import { formatarQuantidade } from "@/lib/ab/briffing";
import { formatarMoeda } from "@/lib/ab/http";

export type PreparoSelecionado = {
  id: string; nome: string; servico: string; porcoes: number | null;
  custo: number | null; parcial?: boolean;
};

const numero = (n: number) => n.toLocaleString("pt-BR", {maximumFractionDigits: 3});

export function ReceitaDoPreparo({ preparo, fichas, fechar, auth, salvo }: {
  auth?: AbAuth; salvo?: () => void;
  preparo: PreparoSelecionado; fichas: FichaTecnica[]; fechar: () => void;
}) {
  const [editando, editar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const ficha = fichas.find(f => f.id === preparo.id);
  const rendimento = Number(ficha?.rendimentoPorcoes);
  const porcoes = preparo.porcoes;
  const previsto = porcoes != null && Number.isFinite(porcoes) && porcoes > 0;
  return <Dialog open onOpenChange={aberto => { if (!aberto && !ocupado) fechar(); }}>
    <DialogContent className="no-print max-h-[90dvh] overflow-y-auto sm:max-w-xl print:hidden">
      <DialogTitle>{preparo.nome}</DialogTitle>
      <DialogDescription>{preparo.servico} · {previsto ? numero(porcoes) + " porções previstas" : "Produção a definir"}</DialogDescription>
      {!ficha ? <p role="status">Ficha indisponível para esta preparação.</p> : <>
        {ficha.nome !== preparo.nome && <p className="text-sm">Receita vinculada · {ficha.nome}</p>}
        {editando && auth && salvo ? <PrecosReceita key={auth.tenantId + ficha.id} auth={auth} ficha={ficha} porcoes={previsto ? porcoes : null}
          salvo={salvo} ocupado={ocupado} setOcupado={setOcupado} cancelar={() => editar(false)}/> : <>
        <div className="grid grid-cols-2 gap-3 rounded-md bg-muted p-3 text-sm">
          <div>Rendimento da receita<strong className="block">{rendimento > 0 ? numero(rendimento) + " porções" : "A definir"}</strong></div>
          <div>Custo do serviço para o prato<strong className="block">{preparo.custo == null ? "Não apurado" : formatarMoeda(preparo.custo) + (preparo.parcial ? " · parcial" : "")}</strong></div>
        </div>
        {auth && salvo && ficha.insumos.length > 0 && <button type="button" className="justify-self-start rounded-md border px-3 py-2 font-medium text-primary"
          onClick={() => editar(true)}>Adicionar ou editar custos</button>}
        {ficha.insumos.length ? <table className="w-full text-sm">
          <thead><tr className="border-b"><th className="py-2 text-left">Insumo</th><th className="text-right">Por porção</th><th className="text-right">Para o serviço</th></tr></thead>
          <tbody>{ficha.insumos.map(i => {
            const qtd = Number(i.quantidadePorPorcao) * Number(i.fatorCorrecao ?? 1);
            const valido = Number.isFinite(qtd) && qtd > 0;
            return <tr key={i.id} className="border-b">
              <td className="py-2">{i.insumoNome}</td>
              <td className="text-right">{valido ? formatarQuantidade(qtd,i.unidadeBase) : "—"}</td>
              <td className="text-right font-medium">{valido && previsto ? formatarQuantidade(qtd*porcoes,i.unidadeBase) : "—"}</td>
            </tr>;
          })}</tbody>
        </table> : <p>Sem insumos cadastrados.</p>}
        <section><h3 className="mb-2 font-semibold">Modo de preparo</h3>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{ficha.modoPreparo?.trim() || "Modo de preparo ainda não cadastrado."}</p>
        </section></>}
      </>}
      {!editando && <button type="button" onClick={fechar} className="justify-self-end rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground">Voltar ao cardápio</button>}
    </DialogContent>
  </Dialog>;
}
