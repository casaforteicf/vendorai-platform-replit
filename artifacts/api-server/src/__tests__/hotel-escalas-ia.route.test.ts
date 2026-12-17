import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { tokenA, TENANT_A, TENANT_B } from "./helpers/auth.js";

const { mockCallOpenAI, MockAiGatewayError } = vi.hoisted(() => {
  class MockAiGatewayError extends Error {
    status: number;
    details: Record<string, unknown>;
    constructor(message: string, status: number, details: Record<string, unknown> = {}) {
      super(message);
      this.status = status;
      this.details = details;
    }
  }
  return { mockCallOpenAI: vi.fn(), MockAiGatewayError };
});

vi.mock("../lib/ai-gateway.js", () => ({
  callOpenAI: mockCallOpenAI,
  AiGatewayError: MockAiGatewayError,
}));

import { authenticate } from "../middlewares/auth.js";
import hotelEscalasIARouter from "../routes/hotel_escalas_ia.js";

const app = express();
app.use(express.json());
app.use("/api", authenticate, hotelEscalasIARouter);

function cenario(id: "economico" | "balanceado" | "reforcado") {
  return {
    id,
    nome: id,
    descricao: "Cenário de teste",
    custoAdicional: 120,
    custoExtras: 120,
    descoberto: 0,
    cobertura: 100,
    risco: "baixo" as const,
    faltas: [0, 0, 0, 0, 0, 0, 0, 0],
    acoes: [{ nome: "Beto · Auxiliar", grupo: 0, motivo: "Cobertura do turno", valor: 120 }],
    setores: [
      { setor: "Cozinha", necessarios: 2, disponiveis: 2, faltam: 0, antes: 0, depois: 0 },
      { setor: "Salão", necessarios: 0, disponiveis: 0, faltam: 0, antes: 0, depois: 0 },
    ],
  };
}

function corpo(ids: Array<"economico" | "balanceado" | "reforcado"> = ["economico", "balanceado", "reforcado"]) {
  return {
    data: "2026-12-01",
    hoje: "2026-12-01",
    hora: "08:00",
    cenarioSelecionado: "economico",
    mensagem: "Organize a equipe",
    historico: [],
    contexto: {
      rotuloDia: "01/12",
      pax: 100,
      morning: 50,
      grupos: [{ grupo: "Cozinha M", janela: "07:30–16:54", meta: 2, presentes: 1, faltam: 1 }],
      colaboradores: [{ nome: "Ana", cargo: "Cozinheira", setor: "Cozinha", turno: "M", regime: "5x2 integral", presente: true }],
      extrasDisponiveis: [{ nome: "Beto", cargo: "Auxiliar", grupos: ["Cozinha M"] }],
      cenarios: ids.map(cenario),
    },
  };
}

function analiseJSON(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    cenarioRecomendado: "economico",
    titulo: "Cenário econômico",
    resumo: "Cobertura completa com menor custo.",
    justificativa: "Usa troca de folga antes de extra.",
    risco: "baixo",
    porSetor: [
      { setor: "Cozinha", situacao: "Coberto", explicacao: "Meta atendida." },
      { setor: "Setor Inventado", situacao: "x", explicacao: "não deve aparecer" },
    ],
    alternativas: [{ cenario: "balanceado", quandoUsar: "Mais descanso", impacto: "Custo similar" }],
    resposta: "Recomendo o cenário econômico.",
    ...overrides,
  });
}

function mockResposta(conteudo: string) {
  mockCallOpenAI.mockResolvedValue({ content: conteudo, inputTokens: 100, outputTokens: 50, costUsd: 0.01, usedByok: false });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/tenants/:tenantId/hotelaria/escalas/ia/composicao", () => {
  it("bloqueia acesso a outro tenant sem chamar a IA", async () => {
    const res = await request(app)
      .post(`/api/tenants/${TENANT_B}/hotelaria/escalas/ia/composicao`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send(corpo());
    expect(res.status).toBe(403);
    expect(mockCallOpenAI).not.toHaveBeenCalled();
  });

  it("retorna a análise da IA e remove setores inventados", async () => {
    mockResposta(analiseJSON());
    const res = await request(app)
      .post(`/api/tenants/${TENANT_A}/hotelaria/escalas/ia/composicao`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send(corpo());
    expect(res.status).toBe(200);
    expect(res.body.iaDisponivel).toBe(true);
    expect(res.body.analise.cenarioRecomendado).toBe("economico");
    expect(res.body.analise.porSetor.map((s: { setor: string }) => s.setor)).not.toContain("Setor Inventado");
    expect(res.body.analise.porSetor.map((s: { setor: string }) => s.setor)).toContain("Salão");
    expect(mockCallOpenAI).toHaveBeenCalledWith(
      TENANT_A,
      "intelligence_analysis",
      expect.any(Array),
      expect.objectContaining({ responseFormat: { type: "json_object" } }),
    );
  });

  it("usa fallback quando a IA recomenda um cenário que não recebeu", async () => {
    mockResposta(analiseJSON({ cenarioRecomendado: "reforcado" }));
    const res = await request(app)
      .post(`/api/tenants/${TENANT_A}/hotelaria/escalas/ia/composicao`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send(corpo(["economico", "balanceado"]));
    expect(res.status).toBe(200);
    expect(res.body.iaDisponivel).toBe(false);
    expect(res.body.analise.cenarioRecomendado).toBe("economico");
    expect(res.body.analise.risco).toBe("baixo");
  });

  it("usa fallback determinístico quando a IA devolve resposta inválida", async () => {
    mockResposta("não é json");
    const res = await request(app)
      .post(`/api/tenants/${TENANT_A}/hotelaria/escalas/ia/composicao`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send(corpo());
    expect(res.status).toBe(200);
    expect(res.body.iaDisponivel).toBe(false);
    expect(res.body.aviso).toContain("inválida");
    expect(res.body.analise.cenarioRecomendado).toBe("economico");
  });

  it("usa fallback determinístico quando a IA falha", async () => {
    mockCallOpenAI.mockRejectedValue(new Error("provedor fora do ar"));
    const res = await request(app)
      .post(`/api/tenants/${TENANT_A}/hotelaria/escalas/ia/composicao`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send(corpo());
    expect(res.status).toBe(200);
    expect(res.body.iaDisponivel).toBe(false);
    expect(res.body.analise.cenarioRecomendado).toBe("economico");
  });

  it("preserva o status 402 quando não há créditos de IA", async () => {
    mockCallOpenAI.mockRejectedValue(new MockAiGatewayError("Saldo insuficiente", 402, {}));
    const res = await request(app)
      .post(`/api/tenants/${TENANT_A}/hotelaria/escalas/ia/composicao`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send(corpo());
    expect(res.status).toBe(402);
    expect(res.body.error).toContain("Saldo insuficiente");
  });
});
