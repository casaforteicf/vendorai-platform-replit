import type { NextFunction, Request, Response } from "express";

/**
 * Devolve o id de correlação do pino-http em toda resposta.
 *
 * Sem isso, falhas 401/403/4xx não deixam nenhum identificador rastreável para
 * o usuário informar ao suporte: o `correlationId` só existia no corpo de erros
 * 500 não tratados. O cabeçalho também é exposto via CORS em `app.ts`.
 */
export function requestIdHeader(req: Request, res: Response, next: NextFunction): void {
  const id = (req as Request & { id?: unknown }).id;
  const value = typeof id === "string" || typeof id === "number" ? String(id).trim() : "";

  if (value) {
    res.setHeader("x-request-id", value);
  }

  next();
}
