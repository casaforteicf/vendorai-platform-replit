import { unidadeDe } from "./comprado-custo.js";

export function consumoPorPorcao(unidade: string, quantidade: number, rendimento: number) {
  const u = unidadeDe(unidade);
  if (!u || !Number.isFinite(rendimento) || rendimento <= 1) return null;
  const valor = quantidade * u.fator / rendimento;
  if (!Number.isFinite(valor) || valor < 0.0001 || valor >= 1e11) return null;
  const unidadeBase = u.familia === "massa" ? "g" : u.familia === "volume" ? "ml" : "un";
  return { unidadeBase, quantidadePorPorcao: valor.toFixed(4) };
}
