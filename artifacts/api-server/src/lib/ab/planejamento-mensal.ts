/**
 * Planejamento mensal — distribuição da previsão de hóspedes.
 *
 * O hotel informa o TOTAL do mês; o sistema distribui por dia com peso maior
 * em fim de semana (configurável). A função é pura e determinística: a soma
 * dos dias é exatamente o total informado (método do maior resto), sem
 * arredondamento que “some” hóspedes.
 */

export type DistribuicaoMensal = {
  mes: string;
  dias: Array<{
    data: string;
    adultos: number;
    criancas: number;
    uh: number | null;
    peso: number;
  }>;
  totais: { adultos: number; criancas: number; uh: number | null; pessoas: number };
  avisos: string[];
};

export function diasDoMes(mes: string): string[] {
  if (!/^\d{4}-\d{2}$/.test(mes)) throw new Error("Mês inválido (use AAAA-MM).");
  const [ano, m] = mes.split("-").map(Number);
  const total = new Date(Date.UTC(ano!, m!, 0)).getUTCDate();
  return Array.from({ length: total }, (_, indice) => `${mes}-${String(indice + 1).padStart(2, "0")}`);
}

export function pesoDoDia(data: string, fatorFimSemana: number): number {
  const dow = new Date(`${data}T12:00:00Z`).getUTCDay(); // 0=domingo
  if (dow === 0 || dow === 6) return fatorFimSemana;
  if (dow === 5) return 1 + (fatorFimSemana - 1) / 2;
  return 1;
}

/** Rateio inteiro com maior resto; a soma bate exatamente com o total. */
export function ratear(total: number, pesos: number[]): number[] {
  if (!Number.isFinite(total) || total < 0) throw new Error("Total não pode ser negativo.");
  if (pesos.length === 0) return [];
  const soma = pesos.reduce((acc, peso) => acc + peso, 0);
  if (soma <= 0) throw new Error("Pesos inválidos.");
  const brutos = pesos.map((peso) => (total * peso) / soma);
  const bases = brutos.map((valor) => Math.floor(valor));
  let resto = Math.round(total - bases.reduce((acc, valor) => acc + valor, 0));
  const ordem = brutos
    .map((valor, indice) => ({ indice, fracao: valor - Math.floor(valor) }))
    .sort((a, b) => b.fracao - a.fracao || a.indice - b.indice);
  for (let i = 0; i < ordem.length && resto > 0; i += 1) {
    bases[ordem[i]!.indice] += 1;
    resto -= 1;
  }
  return bases;
}

export function distribuirMensal(entrada: {
  mes: string;
  adultos: number;
  criancas: number;
  uh?: number | null;
  fatorFimSemana?: number;
}): DistribuicaoMensal {
  const adultos = Math.max(0, Math.round(entrada.adultos));
  const criancas = Math.max(0, Math.round(entrada.criancas));
  const uh = entrada.uh === null || entrada.uh === undefined ? null : Math.max(0, Math.round(entrada.uh));
  const fator = entrada.fatorFimSemana ?? 1.3;
  if (!Number.isFinite(fator) || fator < 1 || fator > 3) throw new Error("Fator de fim de semana deve ficar entre 1 e 3.");

  const dias = diasDoMes(entrada.mes);
  const pesos = dias.map((data) => pesoDoDia(data, fator));
  const adultosPorDia = ratear(adultos, pesos);
  const criancasPorDia = ratear(criancas, pesos);
  const uhPorDia = uh === null ? null : ratear(uh, pesos);

  const avisos: string[] = [];
  if (adultos + criancas === 0) avisos.push("Total de hóspedes do mês é zero; a previsão não gerará demanda.");
  if (uh !== null && uh > adultos + criancas) avisos.push("UH previstas maiores que o total de hóspedes; confira o dado.");

  return {
    mes: entrada.mes,
    dias: dias.map((data, indice) => ({
      data,
      adultos: adultosPorDia[indice]!,
      criancas: criancasPorDia[indice]!,
      uh: uhPorDia ? uhPorDia[indice]! : null,
      peso: pesos[indice]!,
    })),
    totais: {
      adultos,
      criancas,
      uh,
      pessoas: adultos + criancas,
    },
    avisos,
  };
}

/** Rótulo de semana para agrupar compras (segunda a domingo). */
export function semanaDe(data: string): { inicio: string; fim: string; rotulo: string } {
  const d = new Date(`${data}T12:00:00Z`);
  const dow = d.getUTCDay();
  const deslocamento = dow === 0 ? 6 : dow - 1;
  const inicio = new Date(d.getTime() - deslocamento * 86400000);
  const fim = new Date(inicio.getTime() + 6 * 86400000);
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  const br = (x: Date) => `${String(x.getUTCDate()).padStart(2, "0")}/${String(x.getUTCMonth() + 1).padStart(2, "0")}`;
  return { inicio: iso(inicio), fim: iso(fim), rotulo: `${br(inicio)}–${br(fim)}` };
}
