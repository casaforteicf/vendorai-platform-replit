type Linha = { diaSemana:number|null; secao:string; tipo:string; item:string; ativo?:boolean|null };
export function repetirSemana<T extends Linha>(linhas:T[], origem:number, destinos:number[]) {
  const normalizar = (s:string)=>s.trim().replace(/\s+/g," ").toLocaleLowerCase("pt-BR");
  const chave = (l:T)=>JSON.stringify([l.secao,normalizar(l.tipo),normalizar(l.item)]);
  const novas:T[]=[];
  let preservados=0;
  for(const dia of new Set(destinos)){
    if(dia===origem) continue;
    const existentes=new Set(linhas.filter(l=>l.diaSemana===dia || l.diaSemana===null).map(chave));
    for(const l of linhas){
      if(l.diaSemana!==origem || l.ativo===false) continue;
      if(existentes.has(chave(l))){preservados++;continue;}
      existentes.add(chave(l));
      novas.push({...l,diaSemana:dia});
    }
  }
  return {novas,preservados};
}
