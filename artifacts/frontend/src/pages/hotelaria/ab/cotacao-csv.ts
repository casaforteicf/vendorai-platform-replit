export function lerPrecos(texto:string,itens: Array<{itemId:string;insumoNome:string}>) {
  const normal=(v:string)=>v.trim().normalize("NFC").toLocaleLowerCase("pt-BR");
  const linhas=texto.trim().split(/\r?\n/);
  if(linhas.length<2 || !/^(item|insumo);pre[cç]o$/.test(normal(linhas.shift()!))) throw Error("Use o cabeçalho item;preco e uma linha por insumo.");
  const precos:Record<string,string>={};
  for(const linha of linhas){
    const campos=linha.split(";").map(s=>s.trim());
    const [nome="",valor=""]=campos;
    const achados=itens.filter(i=>i.itemId===nome || normal(i.insumoNome)===normal(nome));
    const id=achados[0]?.itemId;
    if(campos.length!==2 || achados.length!==1 || !id || id in precos || !/^\d+([.,]\d{1,4})?$/.test(valor) || !(Number(valor.replace(",","."))>0)){
      throw Error("Confira o nome, duplicidade ou preço do item "+nome);
    }
    precos[id]=valor.replace(",",".");
  }
  return precos;
}
