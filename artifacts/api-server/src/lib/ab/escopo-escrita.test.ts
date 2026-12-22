import { describe, expect, it } from "vitest";
import type { Request } from "express";
import { tenantEscritaAb } from "./escopo.js";

function pedido(empresa: string, usuario?: Record<string, string>) {
  return { params: { tenantId: empresa }, user: usuario, body: { tenantId: "outro" } } as unknown as Request;
}

describe("Empresa autorizada para escrita em A&B", () => {
  const admin = { sub: "operador", tenantId: "aj", role: "admin" };
  it("usa a empresa do token mesmo com outra empresa no corpo", () => {
    expect(tenantEscritaAb(pedido("aj", admin))).toBe("aj");
  });
  it("recusa divergência entre URL e token", () => {
    expect(tenantEscritaAb(pedido("outro", admin))).toBeNull();
  });
  it("recusa sessão ausente e usuário sem permissão", () => {
    expect(tenantEscritaAb(pedido("aj"))).toBeNull();
    expect(tenantEscritaAb(pedido("aj", { ...admin, role: "leitura" }))).toBeNull();
  });
  it("recusa atores de máquina", () => {
    for (const actorType of ["ai", "system"]) {
      expect(tenantEscritaAb(pedido("aj", { ...admin, actorType }))).toBeNull();
    }
  });
});
