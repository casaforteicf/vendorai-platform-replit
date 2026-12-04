import { describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { requestIdHeader } from "./request-id.js";

function fakeResponse() {
  const setHeader = vi.fn();
  return { res: { setHeader } as unknown as Response, setHeader };
}

describe("requestIdHeader", () => {
  it("grava o id de correlação do pino-http no cabeçalho x-request-id", () => {
    const { res, setHeader } = fakeResponse();
    const next = vi.fn() as unknown as NextFunction;

    requestIdHeader({ id: "req-abc" } as unknown as Request, res, next);

    expect(setHeader).toHaveBeenCalledWith("x-request-id", "req-abc");
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("aceita id numérico convertendo para string", () => {
    const { res, setHeader } = fakeResponse();
    requestIdHeader({ id: 42 } as unknown as Request, res, vi.fn() as unknown as NextFunction);

    expect(setHeader).toHaveBeenCalledWith("x-request-id", "42");
  });

  it("não cria cabeçalho quando o id está ausente ou vazio", () => {
    const absent = fakeResponse();
    const empty = fakeResponse();
    const next = vi.fn() as unknown as NextFunction;

    requestIdHeader({} as unknown as Request, absent.res, next);
    requestIdHeader({ id: "   " } as unknown as Request, empty.res, next);

    expect(absent.setHeader).not.toHaveBeenCalled();
    expect(empty.setHeader).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(2);
  });
});
