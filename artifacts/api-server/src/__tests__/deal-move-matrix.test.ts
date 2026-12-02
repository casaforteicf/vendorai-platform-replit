import { describe, expect, it } from "vitest";
import { MOVABLE_PIPELINES, decideDealMove, type DealMoveIntent, type MovablePipeline } from "../lib/deal-move.js";

type Expected =
  | { action: "move" }
  | { action: "resume" }
  | { action: "transfer"; targetPipeline: MovablePipeline; targetStage: string }
  | { action: "invalid"; code: string };

const CASES: Array<{ name: string; from: MovablePipeline; intent: DealMoveIntent; expected: Expected }> = [
  // ── Comercial ──────────────────────────────────────────────────────────────
  { name: "comercial avança dentro da pipeline", from: "comercial", intent: { targetStage: "qualificado" }, expected: { action: "move" } },
  { name: "comercial para trás é decisão do PATCH (não do classificador)", from: "comercial", intent: { targetStage: "novo" }, expected: { action: "move" } },
  { name: "comercial virtual → comercial não é transferência", from: "comercial", intent: { targetPipeline: "comercial", targetStage: "proposta" }, expected: { action: "move" } },
  { name: "comercial → execução exige etapa", from: "comercial", intent: { targetPipeline: "execucao" }, expected: { action: "invalid", code: "MOVE_TARGET_REQUIRED" } },
  { name: "comercial → execução com etapa", from: "comercial", intent: { targetPipeline: "execucao", targetStage: "projeto" }, expected: { action: "transfer", targetPipeline: "execucao", targetStage: "projeto" } },
  { name: "comercial aceita etapa de relacionamento", from: "comercial", intent: { relationshipStage: "parceiro_identificado" }, expected: { action: "move" } },

  // ── Sentinelas nunca são alvo direto ──────────────────────────────────────
  { name: "sentinela de retomada exige o comando de retomada", from: "comercial", intent: { relationshipStage: "aquecimento_retomado" }, expected: { action: "invalid", code: "USE_RESUME_COMMERCIAL_ENDPOINT" } },
  { name: "sentinela de transferência é recusada", from: "comercial", intent: { relationshipStage: "transferido_execucao" }, expected: { action: "invalid", code: "STAGE_IS_SENTINEL" } },

  // ── Aquecimento ───────────────────────────────────────────────────────────
  { name: "aquecimento → etapa comercial é retomada", from: "aquecimento", intent: { targetStage: "novo" }, expected: { action: "resume" } },
  { name: "aquecimento → pipeline comercial é retomada", from: "aquecimento", intent: { targetPipeline: "comercial" }, expected: { action: "resume" } },
  { name: "aquecimento move entre abas internas", from: "aquecimento", intent: { relationshipStage: "aquecimento_cliente" }, expected: { action: "move" } },
  { name: "aquecimento → parceiros é transferência", from: "aquecimento", intent: { targetPipeline: "parceiros", targetStage: "contato" }, expected: { action: "transfer", targetPipeline: "parceiros", targetStage: "contato" } },

  // ── Parceiros ─────────────────────────────────────────────────────────────
  { name: "parceiro → etapa comercial é transferência (não retomada)", from: "parceiros", intent: { targetStage: "novo" }, expected: { action: "transfer", targetPipeline: "comercial", targetStage: "novo" } },
  { name: "parceiro → comercial explícito é transferência", from: "parceiros", intent: { targetPipeline: "comercial", targetStage: "novo" }, expected: { action: "transfer", targetPipeline: "comercial", targetStage: "novo" } },
  { name: "parceiro avança de etapa", from: "parceiros", intent: { relationshipStage: "parceiro_ativo" }, expected: { action: "move" } },

  // ── Operação ──────────────────────────────────────────────────────────────
  { name: "execução move dentro da própria pipeline", from: "execucao", intent: { targetStage: "projeto" }, expected: { action: "move" } },
  { name: "suporte move dentro da própria pipeline", from: "suporte", intent: { targetStage: "chamado_cliente" }, expected: { action: "move" } },

  // ── Pedido vazio ──────────────────────────────────────────────────────────
  { name: "sem destino é recusado", from: "comercial", intent: {}, expected: { action: "invalid", code: "MOVE_TARGET_REQUIRED" } },
];

describe("matriz de transição — decideDealMove", () => {
  for (const testCase of CASES) {
    it(`${testCase.name} (${testCase.from})`, () => {
      const decision = decideDealMove({ pipeline: testCase.from, stage: "origem" }, testCase.intent);
      if (testCase.expected.action === "invalid") {
        expect(decision).toMatchObject({ action: "invalid", code: testCase.expected.code });
        return;
      }
      if (testCase.expected.action === "transfer") {
        expect(decision).toEqual({
          action: "transfer",
          targetPipeline: testCase.expected.targetPipeline,
          targetStage: testCase.expected.targetStage,
        });
        return;
      }
      expect(decision).toEqual({ action: testCase.expected.action });
    });
  }

  it("cobre todas as pipelines móveis", () => {
    for (const pipeline of MOVABLE_PIPELINES) {
      expect(decideDealMove({ pipeline, stage: "x" }, {}).action).toBe("invalid");
    }
  });

  it("nunca devolve retomada a partir de pipeline que não é aquecimento", () => {
    for (const pipeline of MOVABLE_PIPELINES) {
      if (pipeline === "aquecimento") continue;
      const decision = decideDealMove({ pipeline, stage: "x" }, { targetPipeline: "comercial", targetStage: "novo" });
      expect(decision.action).not.toBe("resume");
    }
  });
});
