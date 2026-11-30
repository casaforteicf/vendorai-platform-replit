import { describe, expect, it } from "vitest";
import { resolveMotionPreference } from "./site_generator_motion_preferences.js";
import { resolveToolbarApiBase, toolbarHtml } from "./site_generator_preview_toolbar.js";

describe("Site Generator 2 preview controls", () => {
  it("resolves motion preferences from natural language", () => {
    expect(resolveMotionPreference("deixe as animações mais sutis")).toBe("subtle");
    expect(resolveMotionPreference("quero movimento cinematográfico")).toBe("cinematic");
    expect(resolveMotionPreference("sem animação no site")).toBe("none");
    expect(resolveMotionPreference("deixa a IA escolher a animação automaticamente")).toBe("auto");
  });

  it("ignores messages that are not about motion", () => {
    expect(resolveMotionPreference("troque apenas o texto do hero")).toBeNull();
  });
});

describe("Site Generator 2 toolbar diagnostics", () => {
  it("gera runtime JavaScript sintaticamente válido", () => {
    const html = toolbarHtml("tenant-1", "site-1", "https://app.appvendorai.com");
    const script = html.match(/<script id="vendorai-site2-toolbar-runtime">([\s\S]*?)<\/script>/)?.[1] ?? "";
    expect(script.length).toBeGreaterThan(500);
    // new Function compila sem executar; quebra se o template gerar JS inválido.
    expect(() => new Function(script)).not.toThrow();
  });

  it("chama a API por origem absoluta, não por caminho relativo", () => {
    const html = toolbarHtml("tenant-1", "site-1", "https://app.appvendorai.com");
    expect(html).toContain('apiBase="https://app.appvendorai.com"');
    expect(html).toContain("fetch(apiUrl(path)");
    // Nenhuma chamada pode depender da base do documento blob.
    expect(html).not.toContain("fetch('/api/");
    expect(html).toContain("'/tenants/'+encodeURIComponent(tenantId)");
  });

  it("expõe o motivo real da falha em vez de uma mensagem genérica", () => {
    const html = toolbarHtml("tenant-1", "site-1", "https://app.appvendorai.com");
    expect(html).toContain("'Falha na análise: '+detail");
    expect(html).toContain("'HTTP '+response.status");
    expect(html).toContain("tempo esgotado");
    expect(html).toContain("signal=controller.signal");
    expect(html).not.toContain("'Não foi possível analisar'");
  });

  it("mantém fallback relativo quando a origem é inválida e escapa os ids", () => {
    const html = toolbarHtml('tenant"1', "site-1", "javascript:alert(1)");
    expect(html).toContain('apiBase=""');
    expect(html).toContain('tenantId="tenant\\"1"');
  });

  it("normaliza a origem do painel", () => {
    expect(resolveToolbarApiBase("https://app.appvendorai.com/x?y=1")).toBe("https://app.appvendorai.com");
    expect(resolveToolbarApiBase("http://127.0.0.1:3080")).toBe("http://127.0.0.1:3080");
    expect(resolveToolbarApiBase("")).toBe("");
    expect(resolveToolbarApiBase("app.appvendorai.com")).toBe("");
  });
});
