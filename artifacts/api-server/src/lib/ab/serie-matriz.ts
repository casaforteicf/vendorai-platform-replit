type Origem = {matrizSerieId:string|null;ativo:boolean;status:string};
/** Um ajuste manual rompe o vínculo e protege a exceção na próxima atualização. */
export function podeAtualizarSerie(lista:Origem[],matriz:string,data:string,hoje:string){
 const unico=lista[0];
 return data>=hoje && lista.length===1 && unico?.ativo===true && unico.status==="rascunho" && unico.matrizSerieId===matriz;
}
