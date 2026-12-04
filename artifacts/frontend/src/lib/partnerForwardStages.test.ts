import { describe, expect, it } from "vitest";
import {
  forwardStageMemoryKey,
  pickInitialTargetStage,
  readRememberedStage,
  saveRememberedStage,
} from "./partnerForwardStages";

const available = [
  { key: "novo", label: "Novo" },
  { key: "proposta", label: "Orçamento" },
  { key: "negociacao", label: "Negociação" },
];

describe("seletor de etapa do encaminhamento", () => {
  it("prefere a última etapa usada na parceria", () => {
    expect(pickInitialTargetStage({ remembered: "negociacao", suggested: "proposta", available })).toBe("negociacao");
  });

  it("cai para a etapa sugerida quando a memória não existe ou saiu da configuração", () => {
    expect(pickInitialTargetStage({ remembered: null, suggested: "proposta", available })).toBe("proposta");
    expect(pickInitialTargetStage({ remembered: "removida", suggested: "proposta", available })).toBe("proposta");
  });

  it("não sugere etapa que não existe no destino", () => {
    expect(pickInitialTargetStage({ suggested: "inexistente", available })).toBe("");
    expect(pickInitialTargetStage({ available: [] })).toBe("");
  });

  it("lê e grava a memória por parceria", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    };
    saveRememberedStage("p1", "proposta", storage);
    expect(store.get(forwardStageMemoryKey("p1"))).toBe("proposta");
    expect(readRememberedStage("p1", storage)).toBe("proposta");
    expect(readRememberedStage("p2", storage)).toBeNull();
  });
});
