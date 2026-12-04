/**
 * Leitura dos indicadores do Painel da Hotelaria.
 *
 * Cada consulta é independente: uma fonte que falha (HTTP não OK, erro de
 * rede ou corpo inválido) fica marcada como indisponível em vez de virar uma
 * lista vazia. Assim "zero legítimo" e "não foi possível consultar" têm
 * estados diferentes na tela (achado H01 da auditoria).
 */

export type Fonte = "quartos" | "reservas" | "contas" | "fichas" | "cardapios";

export const FONTES: readonly Fonte[] = ["quartos", "reservas", "contas", "fichas", "cardapios"];

export const NOMES_FONTE: Record<Fonte, string> = {
  quartos: "Quartos",
  reservas: "Reservas",
  contas: "Contas",
  fichas: "Fichas técnicas",
  cardapios: "Cardápios",
};

export type ErroFonte = {
  /** Código HTTP quando a resposta chegou; null em falha de rede/JSON inválido. */
  status: number | null;
  mensagem: string;
};

export type ResultadoFonte<T> =
  | { estado: "ok"; dados: T }
  | { estado: "indisponivel"; erro: ErroFonte };

/** Estado inicial enquanto a consulta está em andamento. */
export type EstadoFonte<T> = { estado: "carregando" } | ResultadoFonte<T>;

export function erroDaResposta(status: number): ErroFonte {
  return { status, mensagem: `HTTP ${status}` };
}

/**
 * Consulta uma fonte e nunca lança: o resultado sempre descreve o que houve.
 */
export async function carregarFonte<T>(
  url: string,
  headers: Record<string, string>,
  buscar: typeof fetch = fetch,
): Promise<ResultadoFonte<T>> {
  let resposta: Response;
  try {
    resposta = await buscar(url, { headers, cache: "no-store" });
  } catch {
    return { estado: "indisponivel", erro: { status: null, mensagem: "Falha de rede" } };
  }
  if (!resposta.ok) {
    return { estado: "indisponivel", erro: erroDaResposta(resposta.status) };
  }
  let dados: unknown;
  try {
    dados = await resposta.json();
  } catch {
    return { estado: "indisponivel", erro: { status: resposta.status, mensagem: "Resposta inválida" } };
  }
  if (dados === null || dados === undefined) {
    return { estado: "indisponivel", erro: { status: resposta.status, mensagem: "Resposta vazia" } };
  }
  return { estado: "ok", dados: dados as T };
}

export type Estadia = { id: string; status: string; arrival_date: string; departure_date: string };

const dia = (valor: string) => String(valor).slice(0, 10);

/**
 * Estadas efetivamente em casa (check-in feito, ainda sem saída).
 * Unidade: estada (reserva ocupando um quarto), não pessoa.
 */
export function estadasEmCheckIn(estadias: readonly Estadia[], hoje: string): number {
  return estadias.filter((estadia) => estadia.status === "checked_in"
    && dia(estadia.arrival_date) <= hoje
    && dia(estadia.departure_date) > hoje).length;
}

/**
 * Reservas ainda previstas (sem check-in) com saída futura.
 * Não inclui `checked_in`: presença efetiva e previsão são indicadores distintos.
 */
export function reservasPrevistas(estadias: readonly Estadia[], hoje: string): number {
  return estadias.filter((estadia) => estadia.status === "reserved"
    && dia(estadia.departure_date) > hoje).length;
}

export function descreverFonteIndisponivel(fonte: Fonte, erro: ErroFonte): string {
  return `${NOMES_FONTE[fonte]} indisponível (${erro.mensagem})`;
}
