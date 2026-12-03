import { describe, expect, it } from "vitest";
import {
  canonizarChaveTenant,
  chavesDoTenant,
  normalizarChaveTenant,
  resolverTenantPorChave,
  type TenantLinha,
} from "../lib/tenant-key.js";

const AJ: TenantLinha = {
  id: "3f3a5b9c-1d2e-4f5a-8b6c-7d8e9f0a1b2c",
  slug: "aj-thermas-irai",
  subdomainSlug: "ajhotel",
  tenantCode: "VAI-000031",
};

const OUTRO: TenantLinha = {
  id: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
  slug: "outro-hotel",
  subdomainSlug: "outro",
  tenantCode: "VAI-000099",
};

function fakeBanco(linhas: TenantLinha[]) {
  const chamadas: string[] = [];
  return {
    chamadas,
    buscarExato: async (chave: string) => {
      chamadas.push(chave);
      const minuscula = chave.toLowerCase();
      return linhas.find((linha) =>
        chavesDoTenant(linha).some((valor) => valor.toLowerCase() === minuscula)) ?? null;
    },
    buscarTodos: async () => linhas,
  };
}

describe("chave de tenant", () => {
  it("normaliza apenas espaços das pontas", () => {
    expect(normalizarChaveTenant("  AJHOTEL \n")).toBe("AJHOTEL");
    expect(normalizarChaveTenant("   ")).toBe("");
  });

  it("canoniza maiúsculas e separadores sem aceitar prefixo", () => {
    expect(canonizarChaveTenant("AJ-Hotel")).toBe("ajhotel");
    expect(canonizarChaveTenant("aj_hotel")).toBe("ajhotel");
    expect(canonizarChaveTenant("ajhotel")).toBe("ajhotel");
    expect(canonizarChaveTenant("aj")).not.toBe("ajhotel");
  });

  it("resolve pelo UUID interno", async () => {
    const banco = fakeBanco([AJ]);
    const resultado = await resolverTenantPorChave(AJ.id, banco.buscarExato, banco.buscarTodos);
    expect(resultado).toEqual({ ok: true, tenantId: AJ.id });
  });

  it("resolve pela chave oficial e ignora maiúsculas/minúsculas", async () => {
    const banco = fakeBanco([AJ]);
    for (const chave of ["ajhotel", "AJHOTEL", "AJ-Hotel", "aj_hotel", "aj-thermas-irai", "VAI-000031"]) {
      const resultado = await resolverTenantPorChave(chave, banco.buscarExato, banco.buscarTodos);
      expect(resultado, chave).toEqual({ ok: true, tenantId: AJ.id });
    }
  });

  it("rejeita chave inexistente sem escolher um tenant por aproximação", async () => {
    const banco = fakeBanco([AJ, OUTRO]);
    for (const chave of ["hotel-inexistente", "aj", "vai-0000"]) {
      const resultado = await resolverTenantPorChave(chave, banco.buscarExato, banco.buscarTodos);
      expect(resultado, chave).toEqual({ ok: false, motivo: "nao_encontrado" });
    }
  });

  it("rejeita chave vazia sem consultar o banco", async () => {
    const banco = fakeBanco([AJ]);
    const resultado = await resolverTenantPorChave("   ", banco.buscarExato, banco.buscarTodos);
    expect(resultado).toEqual({ ok: false, motivo: "vazio" });
    expect(banco.chamadas).toHaveLength(0);
  });

  it("recusa quando duas linhas compartilham a mesma forma canônica", async () => {
    const gemeo: TenantLinha = { ...OUTRO, slug: "aj-hotel", subdomainSlug: null, tenantCode: null };
    const banco = fakeBanco([AJ, gemeo]);
    const resultado = await resolverTenantPorChave("AJ HOTEL", banco.buscarExato, banco.buscarTodos);
    expect(resultado).toEqual({ ok: false, motivo: "ambiguo" });
  });
});
