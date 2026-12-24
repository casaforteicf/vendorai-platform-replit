export class ErroPdv extends Error {}
export function exigir(ok:unknown, mensagem:string): asserts ok {
  if(!ok) throw new ErroPdv(mensagem);
}
export type LinhaPdv = { id:string; quantidade:number; preco:number };
export function totalPdv(itens:LinhaPdv[], desconto=0, taxa=0, gorjeta=0) {
  exigir(itens.length>0 && new Set(itens.map(i=>i.id)).size===itens.length,"Confira os itens repetidos ou ausentes.");
  const inteiro=(x:number)=>Number.isSafeInteger(x) && x>=0;
  let bruto=0;
  for(const i of itens){
    exigir(inteiro(i.preco)&&i.preco>0&&inteiro(i.quantidade)&&i.quantidade>0,"Quantidade ou preço inválido.");
    bruto+=i.quantidade*i.preco;
  }
  exigir([bruto,desconto,taxa,gorjeta].every(inteiro)&&desconto<bruto&&taxa<=10000&&bruto<=1000000000,"Confira desconto, serviço e valores.");
  // Taxa em centésimos de ponto percentual, aplicada após o desconto.
  const servico=Math.round((bruto-desconto)*taxa/10000);
  const total=bruto-desconto+servico+gorjeta;
  exigir(total<=1000000000,"Total acima do limite.");
  return {bruto,desconto,taxa,servico,gorjeta,total};
}
export function resumirTurno(abertura:number, pedidos:{situacao:string;meio:string|null;valores:{total:number}}[]) {
  const meios:Record<string,number>={dinheiro:0,pix:0,debito:0,credito:0,quarto:0};
  let vendas=0, estornos=0, abertos=0;
  for(const p of pedidos) {
    if(p.situacao==="enviado") abertos++;
    if(p.situacao==="estornado") estornos+=p.valores.total;
    if(p.situacao!=="pago") continue;
    exigir(p.meio && Object.prototype.hasOwnProperty.call(meios,p.meio),"Meio de pagamento inválido.");
    meios[p.meio]=(meios[p.meio]??0)+p.valores.total;
    vendas+=p.valores.total;
  }
  return {meios,vendas,estornos,abertos,esperado:abertura+(meios.dinheiro??0)};
}
export function podePdv(perfil:string, acao:string){
  if(perfil==="admin")return true;
  if(acao==="ler")return ["auditor","caixa","garcom","cozinha"].includes(perfil);
  if(acao==="pedido")return ["garcom","caixa"].includes(perfil);
  if(acao==="imprimir")return ["cozinha","garcom","caixa"].includes(perfil);
  return perfil==="caixa"&&["pagar","abrir","fechar","fiscal"].includes(acao);
}
