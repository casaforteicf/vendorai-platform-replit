import { describe, expect, it } from "vitest";
import { canProducePiece, pieceProductionBlocker } from "./piece-production";

describe("produção da peça antes da aprovação", () => {
  it("aceita item planejado — o material vem antes da aprovação da peça", () => {
    expect(canProducePiece("planejado")).toBe(true);
    expect(pieceProductionBlocker("planejado")).toBeNull();
  });

  it("aceita item aprovado e gerado (nova versão)", () => {
    expect(canProducePiece("aprovado")).toBe(true);
    expect(canProducePiece("gerado")).toBe(true);
  });

  it("explica o bloqueio quando a peça está em produção ou publicada", () => {
    expect(canProducePiece("processando")).toBe(false);
    expect(pieceProductionBlocker("processando")).toMatch(/já está em produção/i);
    expect(pieceProductionBlocker("publicado")).toMatch(/nova versão/i);
  });
});
