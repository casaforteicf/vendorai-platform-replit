import { describe, expect, it } from "vitest";
import {
  defaultModulesForFunction,
  resolveModulePermissions,
} from "../lib/module-access.js";

describe("padrão de módulos por função", () => {
  it("vendedor recebe o pacote comercial e não recebe ERP", () => {
    const modules = defaultModulesForFunction("vendedor");
    expect(modules).toContain("leads");
    expect(modules).toContain("deals");
    expect(modules).toContain("proposals");
    expect(modules).not.toContain("erp");
    expect(modules).not.toContain("team");
  });

  it("financeiro recebe ERP e não recebe leads nem conversas", () => {
    const modules = defaultModulesForFunction("financeiro");
    expect(modules).toContain("erp");
    expect(modules).toContain("analytics");
    expect(modules).not.toContain("leads");
    expect(modules).not.toContain("conversations");
  });

  it("suporte recebe conversas e base de conhecimento, não negócios", () => {
    const modules = defaultModulesForFunction("suporte");
    expect(modules).toContain("conversations");
    expect(modules).toContain("knowledge");
    expect(modules).not.toContain("deals");
  });

  it("entrega recebe entregas e não recebe leads", () => {
    const modules = defaultModulesForFunction("entrega");
    expect(modules).toContain("deliveries");
    expect(modules).not.toContain("leads");
  });

  it("administrador recebe todos os módulos gerais", () => {
    const modules = defaultModulesForFunction("administrador");
    for (const key of ["leads", "deals", "erp", "team", "settings", "analytics"]) {
      expect(modules).toContain(key);
    }
    expect(modules).not.toContain("pharmacy");
  });

  it("vertical farmácia adiciona o módulo da farmácia para funções comerciais", () => {
    expect(defaultModulesForFunction("vendedor", "Farmácia")).toContain("pharmacy");
    expect(defaultModulesForFunction("administrador", "farmácia")).toContain("pharmacy");
    expect(defaultModulesForFunction("financeiro", "Farmácia")).not.toContain("pharmacy");
  });

  it("permissões explícitas do admin vencem o padrão da função", () => {
    const explicit = ["dashboard", "leads"];
    expect(resolveModulePermissions({ permissions: explicit, userFunction: "financeiro" })).toEqual(explicit);
  });

  it("permissions = null passa a seguir o padrão da função (não libera tudo)", () => {
    const modules = resolveModulePermissions({ permissions: null, userFunction: "financeiro" });
    expect(modules).toContain("erp");
    expect(modules).not.toContain("leads");

    const allModules = resolveModulePermissions({ permissions: null, userFunction: "administrador" });
    expect(allModules.length).toBeGreaterThan(modules.length);
  });
});
