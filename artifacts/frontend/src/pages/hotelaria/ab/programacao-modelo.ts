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
 for(const linha of tabelaBriefing(texto).split(/\r?\n/)){
  if(!linha.trim())continue;
  if(linha.trim().startsWith("#")){avisos.push(linha);continue;}
  const campos=linha.split(linha.includes("\t")?"\t":";").map(s=>s.trim());
  const [destino="",segmento="",grupo="",item="",f="",unidade="",q="",d="",responsavel=""]=campos;
  if(normal(destino)==="servico")continue;
  if(campos.length<6||!item||!segmento){avisos.push("Revisar linha ignorada: "+linha);continue;}
  if(normal(destino)!==servico){outras++;continue;}
  const dias=!d?[dia]:/diario|todos/.test(normal(d))?todos:todos.filter(n=>normal(d).includes(normal(semana[n-1]!)));
  if(!dias.length)avisos.push("Revise os dias de "+item);
  const chave=normal(segmento)+"|"+normal(item).replace(/\b(da|de|do) /g,"");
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

// Também aceita cópia de planilha ou texto de PDF com colunas separadas por espaços.
export function tabelaBriefing(texto:string){
 if(!/ITEM\s+%\s*PAX/i.test(texto)||!/^\s*ESTUFA\s*:/im.test(texto))return texto;
 const saida:string[]=[];
 let segmento="",pendente="",producao=false,servico="cafe_manha";
 const data=texto.match(/DATA\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i);
 if(data){
   const d=new Date(Date.UTC(Number(data[3]),Number(data[2])-1,Number(data[1])));
   const nome=semana[(d.getUTCDay()||7)-1]!;
   const titulo=normal(texto.split(/\r?\n/)[0]??"");
   if(!titulo.includes(normal(nome)))saida.push("# Data e dia da semana divergentes. Confirme o destino manualmente.");
 }
 const sec:Record<string,string>={"estufa":"Estufa","mesa de salgados":"Mesa de salgados","rechautd":"Réchaud","rechaud":"Réchaud","mesa de doces":"Mesa de doces","mesa sem glutem":"Mesa sem glúten","mesa sem gluten":"Mesa sem glúten","frutas":"Frutas","frios":"Frios","paes":"Pães","sobremesas":"Sobremesas"};
 const medida=(s:string)=>/kg/i.test(s)?"kg":/fatia/i.test(s)?"fatia":/litro/i.test(s)?"litro":/inteir/i.test(s)?"inteira":/unidade|ovos/i.test(s)?"unidade":"";
 for(const raw of texto.split(/\r?\n/)){
   const l=raw.replace(/\s+/g," ").trim().replace(/;/g,",");
   if(!l||/^(ITEM |TOTAL |0( kg)?$|PIZZAS$|TORTAS$|UNIDADES$|FAZER COM$|ESSA$|QUANTIDADE$)/i.test(l))continue;
   const chave=normal(l);
   const titulo=Object.keys(sec).find(k=>chave===k||chave.startsWith(k+":")||chave.startsWith(k+" 0 ")||chave.startsWith(k+" gramas"));
   if(titulo){
     if(pendente)saida.push("# Revisar: "+pendente);
     segmento=sec[titulo]!;pendente="";
     if(titulo==="sobremesas")servico="almoco";
     if(titulo==="frutas")saida.push("# "+l);
     continue;
   }
   if(/^pre[- ]producao|^producao almoco/.test(chave)){
     segmento="Pré-produção";producao=true;pendente="";
     servico=chave.startsWith("pre")?"cafe_manha":"almoco";continue;
   }
   if(/^OBS:/i.test(l)){segmento="";pendente="";continue;}
   if(!segmento){saida.push("# "+l);continue;}
   const linha=(pendente+" "+l).trim().replace(/^(?:\d+[.\-]|·)\s*/,"");
   if(producao){
     const m=linha.match(/^(.+?)\s+(\d+(?:[.,]\d+)?|#VALUE!)\s+(.+?)\s+((?:DI[ÁA]RIO|SEGUNDA|TER[ÇC]A|QUARTA|QUINTA|SEXTA|S[ÁA]BADO|DOMINGO)(?:,\s*\S+)*)(?:\s+(.+))?$/i);
     if(!m){pendente=linha;continue;}
     saida.push([servico,segmento,"",m[1],"",medida(m[3]!)||m[3],m[2],m[4],m[5]??""].join(";"));pendente="";continue;
   }
   const m=linha.match(/^(.+?)\s+(\d+(?:[.,]\d+)?)\s+(\d+(?:[.,]\d+)?)\s+(.+)$/);
   if(!m){
     if(/ 0$/.test(linha)){saida.push([servico,segmento,"",linha.slice(0,-2),"","","0","",""].join(";"));pendente="";}
     else pendente=linha;
     continue;
   }
   if(normal(m[1]!).startsWith("rodada de pao"))segmento="Rodada de pão de queijo";
   let u=medida(m[4]!);
   if(segmento==="Sobremesas"&&u==="kg"){
     saida.push("# "+m[1]+": total "+m[3]+" KG incompatível com cabeçalho em gramas. Confirmar.");
     u="g";
   }
   saida.push([servico,segmento,"",m[1],m[2],u,m[3],"",""].join(";"));
   pendente="";
 }
 if(pendente)saida.push("# Revisar: "+pendente);
 return saida.join("\n");
}
export async function lerPlanilha(buffer:ArrayBuffer){
 const x=await import("xlsx");
 const livro=x.read(buffer,{type:"array",sheetRows:1001});
 if(livro.SheetNames.some((n:string)=>livro.Sheets[n]?.["!fullref"]))throw Error("Planilha muito extensa. Divida em abas de até mil linhas.");
 return livro.SheetNames.map((n:string)=>x.utils.sheet_to_csv(livro.Sheets[n]!,{FS:"\t",blankrows:false})).join("\n");
}
