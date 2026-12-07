/**
 * Qual dia de ocupação alimenta cada serviço — A&B.
 *
 * Regra do hotel (AJ Thermas): a diária começa a valer **depois das 15h**.
 * Quem entra à tarde conta para o lanche da tarde e o jantar do mesmo dia e,
 * depois de dormir, para o café da manhã, o lanche da manhã e o almoço do dia
 * seguinte. Ou seja: os serviços da manhã e do almoço de uma data são
 * dimensionados pelos hóspedes que **dormiram na véspera**, não pelos que vão
 * chegar à noite.
 *
 * Erro que este módulo existe para impedir: usar a ocupação do próprio dia no
 * café da manhã. Isso dimensiona o café com quem ainda não chegou e deixa o
 * café do dia seguinte sem base.
 *
 * O refeitório é dos colaboradores e não segue a diária: usa o próprio dia.
 */

/** Serviços cuja produção é dimensionada pela ocupação da véspera. */
export const SERVICOS_DIA_ANTERIOR = ["cafe_manha", "lanche_manha", "almoco"] as const;

export type ServicoDiaAnterior = (typeof SERVICOS_DIA_ANTERIOR)[number];

export function servicoUsaDiaAnterior(servico: string): servico is ServicoDiaAnterior {
  return (SERVICOS_DIA_ANTERIOR as readonly string[]).includes(servico);
}

/** Data (AAAA-MM-DD) cuja ocupação alimenta o serviço na data informada. */
export function dataBaseOcupacao(data: string, servico: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error(`Data inválida: ${data}`);
  if (!servicoUsaDiaAnterior(servico)) return data;
  const anterior = new Date(`${data}T12:00:00Z`);
  anterior.setUTCDate(anterior.getUTCDate() - 1);
  return anterior.toISOString().slice(0, 10);
}

/** Data anterior, para buscar a faixa de ocupação junto com a do dia. */
export function diaAnterior(data: string): string {
  return dataBaseOcupacao(data, "cafe_manha");
}
