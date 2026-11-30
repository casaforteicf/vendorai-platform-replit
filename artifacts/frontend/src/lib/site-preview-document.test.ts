import { describe, expect, it } from "vitest";
import { resolvePreviewOrigin, upgradeSameHostInsecureUrls, withPreviewBaseUrl } from "./site-preview-document";

const ORIGIN = "https://app.appvendorai.com";
const DOC = '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Site</title></head><body><img src="/api/storage/objects/x.png" alt="x"></body></html>';

describe("site preview document base URL", () => {
  it("injeta <base> logo após <head> para o documento blob resolver URLs relativas", () => {
    const result = withPreviewBaseUrl(DOC, ORIGIN);
    expect(result).toContain(`<head><base href="${ORIGIN}/"><meta charset="utf-8">`);
    // o HTML original continua intacto depois da base
    expect(result).toContain('<img src="/api/storage/objects/x.png" alt="x">');
    expect(result).toContain("</body></html>");
  });

  it("preserva atributos do <head> e não duplica quando já existe <base>", () => {
    const withHeadAttrs = '<html><head data-x="1"><title>t</title></head><body></body></html>';
    expect(withPreviewBaseUrl(withHeadAttrs, ORIGIN)).toContain(`<head data-x="1"><base href="${ORIGIN}/">`);

    const already = '<html><head><base href="https://cdn.example.com/"></head><body></body></html>';
    expect(withPreviewBaseUrl(already, ORIGIN)).toBe(already);
  });

  it("cria <head> quando o HTML só tem <html>, e prefixa fragmentos sem html", () => {
    expect(withPreviewBaseUrl('<html lang="pt"><body>x</body></html>', ORIGIN))
      .toBe(`<html lang="pt"><head><base href="${ORIGIN}/"></head><body>x</body></html>`);
    expect(withPreviewBaseUrl("<section>x</section>", ORIGIN))
      .toBe(`<base href="${ORIGIN}/"><section>x</section>`);
  });

  it("ignora origem inválida, relativa ou não-http", () => {
    expect(withPreviewBaseUrl(DOC, "")).toBe(DOC);
    expect(withPreviewBaseUrl(DOC, "app.appvendorai.com")).toBe(DOC);
    expect(withPreviewBaseUrl(DOC, "javascript:alert(1)")).toBe(DOC);
    expect(withPreviewBaseUrl("", ORIGIN)).toBe("");
  });

  it("normaliza a origem (sem path, sem barra final)", () => {
    expect(resolvePreviewOrigin("https://app.appvendorai.com/site/preview?x=1")).toBe(ORIGIN);
    expect(resolvePreviewOrigin("HTTPS://APP.APPVENDORAI.COM:443")).toBe(ORIGIN);
    expect(resolvePreviewOrigin("http://127.0.0.1:3080/")).toBe("http://127.0.0.1:3080");
    expect(withPreviewBaseUrl(DOC, "https://app.appvendorai.com/")).toContain(`<base href="${ORIGIN}/">`);
  });

  it("promove mídia http do próprio host para https e não toca terceiros", () => {
    const insecure = `<html><head></head><body><img src="http://app.appvendorai.com/api/storage/objects/a.png" alt="a"><img src="http://cdn.cliente.com/b.png" alt="b"></body></html>`;
    expect(upgradeSameHostInsecureUrls(insecure, ORIGIN)).toContain('src="https://app.appvendorai.com/api/storage/objects/a.png"');
    expect(upgradeSameHostInsecureUrls(insecure, ORIGIN)).toContain('src="http://cdn.cliente.com/b.png"');
    // Em desenvolvimento (preview http), nada é promovido.
    expect(upgradeSameHostInsecureUrls(insecure, "http://127.0.0.1:3080")).toBe(insecure);
  });

  it("mantém mídia https intacta", () => {
    const secure = `<html><head></head><body><img src="https://app.appvendorai.com/api/storage/objects/a.png"></body></html>`;
    expect(upgradeSameHostInsecureUrls(secure, ORIGIN)).toBe(secure);
  });
});
