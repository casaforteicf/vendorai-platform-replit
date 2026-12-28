export function diasValidos(valores: unknown[]): string[] {
  return [...new Set(valores.filter((d): d is string =>
    typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
    Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d
  ))].sort();
}

export function periodo(de: string, ate: string): string[] {
  if (!diasValidos([de]).length || !diasValidos([ate]).length || ate < de) return [];
  const quantidade = (Date.parse(ate) - Date.parse(de)) / 86400000 + 1;
  if (quantidade > 31) return [];
  return Array.from({ length: quantidade }, (_, i) =>
    new Date(Date.parse(de) + i * 86400000).toISOString().slice(0,10));
}

export function urlRevisao(datas: string[]) {
  return "/hotelaria/restaurante/revisar-selecao?datas=" + diasValidos(datas).join(",");
}

export function somenteMarcados<T extends {data:string}>(dias: T[], datas: string[]) {
  return dias.filter(dia => datas.includes(dia.data));
}
