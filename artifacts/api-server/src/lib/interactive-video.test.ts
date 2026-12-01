import { describe, expect, it } from "vitest";
import { buildCaptionsVtt, buildInteractiveVideoBlock, injectInteractiveVideo, resolveInteractiveVideoInput, whatsappHref } from "./interactive-video";

const CONFIG = {
  name: "Kraft Esquadrias",
  cta: "Solicitar orçamento",
  whatsapp: "(48) 99999-1234",
  videos: ["/objects/tenants/t/generated/hero.mp4"],
} as any;

describe("vídeo interativo na página", () => {
  it("monta o bloco com vídeo, CTA cronometrado e WhatsApp", () => {
    const input = resolveInteractiveVideoInput(CONFIG)!;
    const block = buildInteractiveVideoBlock(input);
    expect(block).toContain('data-vai-interactive-video');
    expect(block).toContain('data-cta-at="8"');
    expect(block).toContain("/objects/tenants/t/generated/hero.mp4");
    expect(block).toContain("Solicitar orçamento");
    expect(block).toContain("https://wa.me/5548999991234");
    expect(block).toContain("Falar no WhatsApp");
    expect(block).toContain("data-vai-interactive-video-runtime");
  });

  it("injeta antes de </body> e não duplica", () => {
    const html = "<html><body><h1>Site</h1></body></html>";
    const once = injectInteractiveVideo(html, resolveInteractiveVideoInput(CONFIG));
    expect(once.indexOf("data-vai-interactive-video")).toBeLessThan(once.indexOf("</body>"));
    expect(injectInteractiveVideo(once, resolveInteractiveVideoInput(CONFIG))).toBe(once);
  });

  it("não injeta sem vídeo válido", () => {
    const html = "<html><body>x</body></html>";
    expect(injectInteractiveVideo(html, null)).toBe(html);
    expect(resolveInteractiveVideoInput({ ...CONFIG, videos: [] } as any)).toBeNull();
    expect(resolveInteractiveVideoInput({ ...CONFIG, videos: ["javascript:alert(1)"] } as any)).toBeNull();
  });

  it("escapa conteúdo e normaliza WhatsApp", () => {
    const block = buildInteractiveVideoBlock({
      videoSrc: "/objects/a.mp4",
      ctaLabel: '<script>alert("x")</script>',
      ctaHref: '"><img src=x>',
      whatsappHref: whatsappHref("11999998888"),
    });
    expect(block).not.toContain('<script>alert("x")</script>');
    expect(block).toContain("&lt;script&gt;");
    expect(block).toContain("https://wa.me/5511999998888");
    expect(whatsappHref("123")).toBeNull();
  });

  it("renderiza capítulos clicáveis, escolhas e legendas", () => {
    const input = resolveInteractiveVideoInput({ ...CONFIG, headline: "Esquadrias de PVC sob medida" } as any)!;
    const block = buildInteractiveVideoBlock(input);
    expect(block).toContain('data-vai-chapter="0"');
    expect(block).toContain('data-vai-chapter="4"');
    expect(block).toContain('data-vai-chapter="9"');
    expect(block).toContain("Como funciona");
    expect(block).toContain('class="vai-iv-cta-alt"');
    expect(block).toContain('<track kind="captions"');
    expect(block).toContain("data-vai-interactive-video-runtime=\"v2\"");
  });

  it("gera WebVTT com o texto do site e nada quando não há texto", () => {
    const vtt = buildCaptionsVtt({ headline: "Esquadrias de PVC", cta: "Solicitar orçamento" })!;
    expect(vtt.startsWith("WEBVTT")).toBe(true);
    expect(vtt).toContain("00:00:00.500 --> 00:00:05.000");
    expect(vtt).toContain("Esquadrias de PVC");
    expect(vtt).toContain("00:00:09.000 --> 00:00:14.500");
    expect(buildCaptionsVtt({})).toBeNull();
  });

  it("respeita CTA antecipado e rótulo customizado", () => {
    const input = resolveInteractiveVideoInput(CONFIG, { ctaAtSeconds: 4, ctaLabel: "Ver obras" })!;
    const block = buildInteractiveVideoBlock(input);
    expect(block).toContain('data-cta-at="4"');
    expect(block).toContain("Ver obras");
  });
});
