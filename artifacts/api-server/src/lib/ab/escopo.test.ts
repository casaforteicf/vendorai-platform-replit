import { describe, expect, it } from "vitest";
import type { Request } from "express";
import { abAllowed } from "./escopo.js";

/**
 * Guard de tenant do módulo A&B.
 *
 * Toda rota do módulo depende desta função: ela compara o `tenantId` da URL com
 * o do token e decide se a escrita é permitida. É a primeira camada de
 * isolamento (a segunda é a RLS via `set_config` em `withTenantTx`).
 *
 * O briefing exige isolamento entre tenants como critério de aceite; estes
 * testes provam a regra sem precisar de banco.
 */

type Ator = {
  sub?: string;
  tenantId?: string;
  actorType?: string;
  platformRole?: string;
  role?: string;
  userFunction?: string;
};

function reqCom(ator: Ator | undefined): Request {
  return { user: ator } as unknown as Request;
}

describe("abAllowed — leitura", () => {
  it("libera o mesmo tenant", () => {
    expect(abAllowed(reqCom({ sub: "u1", tenantId: "hotel-1" }), "hotel-1")).toBe(true);
  });

  it("recusa outro tenant mesmo com usuário válido", () => {
    expect(abAllowed(reqCom({ sub: "u1", tenantId: "hotel-1" }), "hotel-2")).toBe(false);
  });

  it("recusa requisição sem usuário autenticado", () => {
    expect(abAllowed(reqCom(undefined), "hotel-1")).toBe(false);
  });

  it("recusa usuário sem sub (token incompleto)", () => {
    expect(abAllowed(reqCom({ tenantId: "hotel-1" }), "hotel-1")).toBe(false);
  });

  it("recusa ator de máquina (ai) mesmo com tenant correto", () => {
    expect(abAllowed(reqCom({ sub: "a1", tenantId: "hotel-1", actorType: "ai" }), "hotel-1")).toBe(false);
  });

  it("recusa ator de máquina (system) mesmo com tenant correto", () => {
    expect(abAllowed(reqCom({ sub: "s1", tenantId: "hotel-1", actorType: "system" }), "hotel-1")).toBe(false);
  });
});

describe("abAllowed — escrita", () => {
  it("libera admin do próprio hotel", () => {
    expect(
      abAllowed(reqCom({ sub: "u1", tenantId: "hotel-1", role: "admin" }), "hotel-1", true),
    ).toBe(true);
  });

  it("libera tenant_admin", () => {
    expect(
      abAllowed(reqCom({ sub: "u1", tenantId: "hotel-1", platformRole: "tenant_admin" }), "hotel-1", true),
    ).toBe(true);
  });

  it("libera função administrador", () => {
    expect(
      abAllowed(reqCom({ sub: "u1", tenantId: "hotel-1", userFunction: "administrador" }), "hotel-1", true),
    ).toBe(true);
  });

  it("recusa membro comum na escrita", () => {
    expect(
      abAllowed(reqCom({ sub: "u1", tenantId: "hotel-1", role: "member" }), "hotel-1", true),
    ).toBe(false);
  });

  it("recusa escrita de admin em outro hotel", () => {
    expect(
      abAllowed(reqCom({ sub: "u1", tenantId: "hotel-1", role: "admin" }), "hotel-2", true),
    ).toBe(false);
  });
});
