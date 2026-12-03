import { describe, expect, it } from "vitest";
import { ApiFailure, describeApiFailure, readApiFailure } from "./apiFailure";

function jsonResponse(body: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(body), {
    status: 500,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

describe("readApiFailure", () => {
  it("usa a mensagem do backend e preserva status, endpoint e correlationId", async () => {
    const failure = await readApiFailure(
      jsonResponse({ error: "Sem permissão para este tenant", correlationId: "req-123" }, { status: 403 }),
      "Não foi possível carregar",
      "/api/tenants/x/leads",
    );

    expect(failure).toBeInstanceOf(ApiFailure);
    expect(failure.message).toBe("Sem permissão para este tenant");
    expect(failure.status).toBe(403);
    expect(failure.endpoint).toBe("/api/tenants/x/leads");
    expect(failure.correlationId).toBe("req-123");
  });

  it("cai para a mensagem padrão com o status quando o corpo não traz error/message", async () => {
    const failure = await readApiFailure(jsonResponse({}), "Não foi possível carregar os leads", "/api/tenants/x/leads");

    expect(failure.message).toBe("Não foi possível carregar os leads (HTTP 500)");
    expect(failure.status).toBe(500);
  });

  it("aceita corpo não-JSON sem quebrar e lê o correlation id do cabeçalho", async () => {
    const failure = await readApiFailure(
      new Response("<html>gateway</html>", { status: 502, headers: { "x-request-id": "hdr-9" } }),
      "Falha na comunicação",
      "/api/tenants/x/deals",
    );

    expect(failure.message).toBe("Falha na comunicação (HTTP 502)");
    expect(failure.status).toBe(502);
    expect(failure.correlationId).toBe("hdr-9");
  });

  it("não expõe o corpo bruto da resposta", async () => {
    const failure = await readApiFailure(
      jsonResponse({ error: "Erro interno", stack: "segredo", tenantId: "outro-tenant" }, { status: 500 }),
      "Falha",
    );

    expect(failure.message).toBe("Erro interno");
    expect(JSON.stringify(failure)).not.toContain("segredo");
    expect(JSON.stringify(failure)).not.toContain("outro-tenant");
  });
});

describe("describeApiFailure", () => {
  it("preserva os detalhes de um ApiFailure", () => {
    const details = describeApiFailure(
      new ApiFailure("Falhou", { status: 500, endpoint: "/api/x", correlationId: "abc" }),
      "padrão",
    );

    expect(details).toEqual({ message: "Falhou", status: 500, endpoint: "/api/x", correlationId: "abc" });
  });

  it("usa a mensagem de um Error comum", () => {
    expect(describeApiFailure(new Error("rede caiu"), "padrão")).toEqual({ message: "rede caiu" });
  });

  it("usa a mensagem padrão para valores desconhecidos ou vazios", () => {
    expect(describeApiFailure(undefined, "padrão")).toEqual({ message: "padrão" });
    expect(describeApiFailure(new Error("   "), "padrão")).toEqual({ message: "padrão" });
  });
});
