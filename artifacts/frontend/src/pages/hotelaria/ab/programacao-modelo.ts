export const semana=["Seg","Ter","Qua","Qui","Sex","Sáb","Dom"];
export const todos=[1,2,3,4,5,6,7];
export const unidades=["unidade","fatia","inteira","litro","kg","g","porcao"];
export type Grupo={segmento:string;grupo:string};
export type Item=Grupo & {item:string;unidade:string;fator:number|null;dias:number[]};
export type Preparo={item:string;unidade:string;referencia:number|null;base:number|null;dias:number[];responsavel:string;horario:string;validade:number|null;inicio:string|null;fim:string|null;cobertura:number;rendimento:number};
export type Plano={revisao:number;grupos:Grupo[];preparos:Preparo[]};
export const normal=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase().replace(/\s+/g," ");
export const numero=(s:string)=>s.trim()!=="" && Number.isFinite(Number(s.replace(",",".")))?Number(s.replace(",",".")):null;
export function preparo(item="",referencia:number|null=null,unidade="unidade",dias=todos):Preparo{
 return {item,referencia,unidade,dias,base:null,responsavel:"",horario:"",validade:null,inicio:null,fim:null,cobertura:100,rendimento:100};
}
export function referenciaAJ(servico:string,dia:number){
 const grupos:Grupo[]=[],itens:Item[]=[],preparos:Preparo[]=[];
 function adicionar(segmento:string,lista:string){for(const grupo of lista.split("|"))grupos.push({segmento,grupo});}
 if(servico==="cafe_manha"){
   for(const s of "Estufa|Rodada de pão de queijo|Mesa de salgados|Réchaud|Mesa de doces|Mesa sem glúten|Frutas|Frios|Pães".split("|"))adicionar(s,s);
   const alternados=[1,3,5];
   for(const [nome,q] of [["Sanduichão",13.88],["Nega maluca",18.5],["Bolo simples (baunilha, limão, churros, amendoim, cenoura, formigueiro, fubá)",12.03],["Rocambole",9.25],["Bolo caramelado (abacaxi, laranja, banana)",9.25]] as const)preparos.push(preparo(nome,q,"fatia"));
   preparos.push(preparo("Torta fria",0.93,"inteira"),preparo("Polenta",29.48,"fatia",alternados),preparo("Molho de cachorro-quente",null,"litro",alternados));
   for(const [nome,q] of [["Mini pudim",15.72],["Mini pudim de maria-mole ou leite Ninho",15.72],["Docinho do céu",15.72],["Brownie",33.41],["Torta de ricota",29.48],["Profiteroles",19.65]] as const)preparos.push(preparo(nome,q,"unidade",alternados));
   for(const nome of ["Bolo sem glúten","Pão sem glúten"])preparos.push(preparo(nome,9.83,"fatia",alternados));
 }else if(["almoco","jantar"].includes(servico)){
   adicionar("Proteínas","Gado|Carne com molho|Frango|Peixe|Suíno ou cordeiro");
   adicionar("Massas","Massa 1|Massa 2|Lasanha");
   adicionar("Acompanhamentos","Arroz|Feijão|Risoto|Fritura 1|Fritura 2|Caramelado|Recheado 1|Recheado 2|Farofa|Bolinhos");
   adicionar("Saladas","Saladas");
   if(servico==="almoco"){
    adicionar("Sobremesas","Sobremesas");
    for(const item of "Pudim|Creme|Sagu|Torta de bolacha de creme Porto Alegre|Mousse de limão|Bolo na taça de quatro leites com morango|Pavlova com creme de confeiteiro|Coroa de profiteroles|Banoffee|Cheesecake de morango|Brigadeiro de bolo|Brigadeirão de chocolate|Livre|Pêssego|Figo".split("|"))itens.push({segmento:"Sobremesas",grupo:"Sobremesas",item,unidade:"g",fator:null,dias:[dia]});
   }
 }
 return {grupos,itens,preparos};
}
export function lerTabela(texto:string,servico:string,dia:number){
 const itens:Item[]=[],preparos:Preparo[]=[],grupos:Grupo[]=[],avisos:string[]=[];
 const vistos=new Set<string>();
 let frutas=0,outras=0;
 for(const linha of texto.split(/\r?\n/)){
  if(!linha.trim())continue;
  if(linha.trim().startsWith("#")){avisos.push(linha);continue;}
  const campos=linha.split(linha.includes("\t")?"\t":";").map(s=>s.trim());
  const [destino="",segmento="",grupo="",item="",f="",unidade="",q="",d="",responsavel=""]=campos;
  if(normal(destino)==="servico")continue;
  if(campos.length<6||!item||!segmento){avisos.push("Revisar linha ignorada: "+linha);continue;}
  if(normal(destino)!==servico){outras++;continue;}
  const dias=!d?[dia]:/diario|todos/.test(normal(d))?todos:todos.filter(n=>normal(d).includes(normal(semana[n-1]!)));
  if(!dias.length)avisos.push("Revise os dias de "+item);
  const chave=normal(item).replace(/\b(da|de|do) /g,"");
  if(vistos.has(chave))avisos.push("Possível duplicata: "+item);
  vistos.add(chave);
  if(normal(segmento).includes("producao")){
    preparos.push({...preparo(item,numero(q),unidade,dias),responsavel});continue;
  }
  const fator=numero(f);
  if(!fator)avisos.push("Verifique a porção de "+item);
  if(normal(segmento)==="frutas")frutas+=(fator??0)*(unidade==="kg"?1000:1);
  if(normal(segmento)==="sobremesas" && (unidade==="kg" || unidade==="g"))avisos.push(item+": confira gramas por hóspede e total impresso "+q+"; o total não será importado.");
  const g={segmento,grupo:grupo||segmento};
  itens.push({...g,item,unidade:normal(unidade),fator,dias});
  grupos.push(g);
 }
 if(frutas)avisos.push("Frutas: "+frutas.toFixed(1)+" g por pessoa. Compare com o total do cabeçalho.");
 if(outras)avisos.push(outras+" linhas de outros serviços foram separadas. Abra o serviço correspondente para importá-las.");
 return {grupos,itens,preparos,avisos};
}
