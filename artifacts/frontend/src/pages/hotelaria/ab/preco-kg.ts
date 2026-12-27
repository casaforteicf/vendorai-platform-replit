export function numeroBR(v: string) {
  return /^(?:\d+|\d*[.,]\d+)$/.test(v.trim()) ? Number(v.trim().replace(",", ".")) : NaN;
}
export function pesoCatalogo(item?: { id: string }) {
  const peso = (item as { kgReferencia?: string | null } | undefined)?.kgReferencia;
  return peso == null ? "" : String(Number(peso)).replace(".", ",");
}
export function referenciaKg(unidade: string) {
  const u = unidade.trim().toLowerCase();
  if (/^(g|gr|gramas?|kg|quilos?)$/.test(u)) return null;
  return /^(ml|l|lt|litros?)$/.test(u) ? "litro" : "unidade";
}
export function precoKg(u: string, peso: string, anterior: number | null, entrada?: string) {
  const ref = referenciaKg(u);
  const kg = ref ? numeroBR(peso) : 1;
  const pequena = /^(g|gr|gramas?|ml)$/i.test(u.trim());
  const fator = kg / (pequena ? 1000 : 1);
  const valido = kg > 0 && kg <= 100000 && Number(kg.toFixed(6)) === kg;
  const exibido = anterior == null || !valido ? "" : String(Number((anterior / fator).toFixed(6))).replace(".",",");
  const texto = entrada ?? exibido;
  const bruto = numeroBR(texto) * fator;
  const convertido = Number(bruto.toFixed(5));
  const exato = Number.isFinite(bruto) && convertido > 0 && convertido <= 1e8 && Math.abs(bruto-convertido) < 1e-12;
  const preco = entrada === undefined && anterior != null ? anterior : valido && exato ? convertido : NaN;
  return { ref, kg, valido, texto, preco, exibido, fator, erro:entrada !== undefined && !Number.isFinite(preco) };
}
