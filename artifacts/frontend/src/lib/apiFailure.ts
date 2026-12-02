/**
 * Erros de leitura da API que precisam aparecer como erro para o usuário.
 *
 * O CRM não pode transformar falha de consulta em "lista vazia": o operador
 * precisa distinguir "não há registros" de "a consulta falhou". Este módulo
 * padroniza a mensagem, o status HTTP e o código de correlação devolvido pelo
 * backend, sem expor o corpo inteiro da resposta nem dados de outros tenants.
 */

export type ApiFailureDetails = {
  message: string;
  status?: number;
  endpoint?: string;
  correlationId?: string | null;
};

export class ApiFailure extends Error {
  readonly status?: number;
  readonly endpoint?: string;
  readonly correlationId?: string | null;

  constructor(
    message: string,
    details: { status?: number; endpoint?: string; correlationId?: string | null } = {},
  ) {
    super(message);
    this.name = "ApiFailure";
    this.status = details.status;
    this.endpoint = details.endpoint;
    this.correlationId = details.correlationId;
  }
}

function readServerMessage(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const record = payload as Record<string, unknown>;
  const candidate = [record["error"], record["message"], record["detail"]]
    .find((value): value is string => typeof value === "string" && value.trim().length > 0);
  return candidate?.trim() ?? "";
}

function readCorrelationId(payload: unknown, response: Response): string | null {
  if (payload && typeof payload === "object") {
    const value = (payload as Record<string, unknown>)["correlationId"];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  const header = response.headers.get("x-request-id") ?? response.headers.get("x-correlation-id");
  return header?.trim() || null;
}

/**
 * Consome o corpo de uma resposta não-ok e devolve um `ApiFailure` tipado.
 * Chamar apenas quando a resposta será descartada (o corpo é consumido).
 */
export async function readApiFailure(
  response: Response,
  fallbackMessage: string,
  endpoint?: string,
): Promise<ApiFailure> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  const serverMessage = readServerMessage(payload);
  const correlationId = readCorrelationId(payload, response);

  return new ApiFailure(serverMessage || `${fallbackMessage} (HTTP ${response.status})`, {
    status: response.status,
    endpoint,
    correlationId,
  });
}

/** Normaliza qualquer erro de query para o formato exibido pelo componente de erro. */
export function describeApiFailure(error: unknown, fallbackMessage: string): ApiFailureDetails {
  if (error instanceof ApiFailure) {
    return {
      message: error.message,
      status: error.status,
      endpoint: error.endpoint,
      correlationId: error.correlationId,
    };
  }
  if (error instanceof Error && error.message.trim()) {
    return { message: error.message.trim() };
  }
  return { message: fallbackMessage };
}
