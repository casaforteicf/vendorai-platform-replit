import { describe, expect, it } from "vitest";
import { avaliarCopy, instrucaoCorretiva } from "./copy-quality.js";

describe("avaliarCopy — portão de qualidade da copy", () => {
  it("rejeita a copy vazia observada em produção", () => {
    const qualidade = avaliarCopy({
      headline: "Descubra tudo sobre Pacotes 2027 no AJ Termas",
      supportingText: "Entenda as opções disponíveis e o que faz a diferença na sua escolha.",
      cta: "Reserve agora",
    });
    expect(qualidade.ok).toBe(false);
    expect(qualidade.bloqueantes.join(" | ")).toMatch(/frase vazia/);
  });

  it("aceita copy com fato concreto e CTA com verbo", () => {
    const qualidade = avaliarCopy({
      headline: "Férias em família com tudo incluso em Iraí",
      supportingText: "Open bar, open food e recreação infantil nas diárias de julho.",
      cta: "Garantir meu pacote",
    });
    expect(qualidade.ok).toBe(true);
    expect(qualidade.avisos).toHaveLength(0);
  });

  it("rejeita headline que repete o tema do briefing", () => {
    const qualidade = avaliarCopy({
      headline: "Pacotes 2027 no AJ Termas Hotel Iraí",
      supportingText: "Estrutura completa com piscina aquecida e pensão completa.",
      cta: "Reservar",
    }, "Pacotes 2027 no AJ Termas Hotel Iraí");
    expect(qualidade.ok).toBe(false);
    expect(qualidade.bloqueantes.join(" | ")).toMatch(/repete o tema/);
  });

  it("rejeita CTA sem verbo de ação", () => {
    const qualidade = avaliarCopy({
      headline: "Descanso de verdade no feriado de Tiradentes",
      supportingText: "Piscina aquecida, spa e pensão completa para a família.",
      cta: "Melhores condições",
    });
    expect(qualidade.ok).toBe(false);
    expect(qualidade.bloqueantes.join(" | ")).toMatch(/CTA sem verbo/);
  });

  it("avisa (sem bloquear) quando não há elemento concreto", () => {
    const qualidade = avaliarCopy({
      headline: "Um feriado para relaxar de verdade",
      supportingText: "Aproveite cada minuto com quem você gosta, sem se preocupar.",
      cta: "Reserve agora",
    });
    expect(qualidade.avisos.join(" | ")).toMatch(/nenhum elemento concreto/);
  });

  it("instrução corretiva cita os problemas encontrados", () => {
    const qualidade = avaliarCopy({
      headline: "Descubra",
      supportingText: "Saiba mais sobre o que faz a diferença.",
      cta: "",
    });
    const instrucao = instrucaoCorretiva(qualidade);
    expect(instrucao).toContain("rejeitada pelo controle de qualidade");
    expect(instrucao).toContain("headline");
    expect(instrucao).toContain("CTA ausente");
  });
});
