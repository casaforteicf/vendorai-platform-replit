type Baixa={id:string;dataServico:string|null;servicoDestino:string|null;insumoId:string;unidadeBase:string;quantidadeBase:string;status:string;baixaAplicadaEm:Date|null};
const chave=(data:string,servico:string,id:string,unidade:string)=>JSON.stringify([data,servico,id,unidade]);
/** Consome cada baixa uma única vez por cálculo. Nunca grava no estoque. */
export function conciliarRetiradas(baixas:Baixa[]){
 const vistos=new Set<string>(),restante=new Map<string,number>();
 for(const b of baixas){
   if(vistos.has(b.id)||!b.baixaAplicadaEm||b.status!=="entregue"||!b.dataServico||!b.servicoDestino)continue;
   vistos.add(b.id);
   const k=chave(b.dataServico,b.servicoDestino,b.insumoId,b.unidadeBase);
   restante.set(k,(restante.get(k)??0)+Number(b.quantidadeBase));
 }
 return (data:string,servico:string,id:string,unidade:string,necessario:number)=>{
   const k=chave(data,servico,id,unidade);
   const saldo=restante.get(k)??0;
   const utilizado=Math.min(saldo,Math.max(0,necessario));
   restante.set(k,saldo-utilizado);
   return utilizado;
 };
}
