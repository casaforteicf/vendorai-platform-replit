import { describe, expect, it } from "vitest";
import { isPlatformAppHost, tenantSlugFromHost } from "./appHost";

describe("isPlatformAppHost", () => {
  it("reconhece a aplicação em produção, homologação e hosts app.*", () => {
    expect(isPlatformAppHost("app.appvendorai.com")).toBe(true);
    expect(isPlatformAppHost("homolog.appvendorai.com")).toBe(true);
    expect(isPlatformAppHost("homolog2.appvendorai.com")).toBe(true);
    expect(isPlatformAppHost("crm.app.appvendorai.com")).toBe(true);
    expect(isPlatformAppHost("APP.APPVENDORAI.COM")).toBe(true);
  });

  it("não trata site de tenant nem domínio externo como aplicação", () => {
    expect(isPlatformAppHost("casaforteicf.appvendorai.com")).toBe(false);
    expect(isPlatformAppHost("appvendorai.com")).toBe(false);
    expect(isPlatformAppHost("appvendorai.com.br")).toBe(false);
    expect(isPlatformAppHost("localhost")).toBe(false);
  });
});

describe("tenantSlugFromHost", () => {
  it("não devolve slug para a aplicação (evita 'Site não encontrado')", () => {
    expect(tenantSlugFromHost("app.appvendorai.com")).toBeNull();
    expect(tenantSlugFromHost("homolog.appvendorai.com")).toBeNull();
    expect(tenantSlugFromHost("homolog2.appvendorai.com")).toBeNull();
  });

  it("devolve o slug de site público de tenant", () => {
    expect(tenantSlugFromHost("casaforteicf.appvendorai.com")).toBe("casaforteicf");
    expect(tenantSlugFromHost("Windoor-Acabamentos.appvendorai.com")).toBe("windoor-acabamentos");
  });

  it("devolve null para host que não é subdomínio de tenant", () => {
    expect(tenantSlugFromHost("appvendorai.com")).toBeNull();
    expect(tenantSlugFromHost("outrodominio.com")).toBeNull();
  });
});
