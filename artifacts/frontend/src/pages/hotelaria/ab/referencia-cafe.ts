export type RefCafe = {grupo:string; nome:string; fator:number|null; unidade:string};
export function chaveCafe(nome:string) {
  return nome.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/^\s*\d+[.-]\s*|^\s*·\s*/,"").replace("preencher duas formas da estufa com pao de queijo","pao de queijo (duas formas)").replace(/\s+/g," ").trim();
}
export function totalCafe(fator:number, unidade:string, base:number) {
  const escala = unidade==="kg" || unidade==="litro" ? 1000 : 1;
  return Math.round(fator*base*escala+1e-8)/escala;
}
export function numeroCafe(n:number) { return n.toLocaleString("pt-BR",{maximumFractionDigits:4}); }
