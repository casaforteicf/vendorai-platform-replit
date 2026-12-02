import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  AQUECIMENTO_STAGE_ORDER,
  COMMERCIAL_STAGE_ORDER,
  EXECUTION_STAGE_ORDER,
  PARTNER_STAGE_ORDER,
  SCOUT_STAGE_ORDER,
  SENTINEL_STAGES,
  SUPPORT_STAGE_ORDER,
  TERMINAL_DEAL_STAGES,
  TERMINAL_RELATIONSHIP_STAGES,
  TERMINAL_WORK_STAGES,
  isSentinelStage,
  pipelineStages,
} from "../lib/pipeline-progress.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = resolve(HERE, "../../../frontend");

const ALL_PIPELINES = ["comercial", "execucao", "suporte", "aquecimento", "parceiros", "scout"] as const;

describe("catálogo único de etapas (CRM-PIPELINE-CONFIABILIDADE)", () => {
  it("mantém a ordem de avanço histórica de cada pipeline", () => {
    expect([...COMMERCIAL_STAGE_ORDER]).toEqual([
      "novo", "qualificado", "proposta", "negociacao", "conferencia_estoque", "contrato", "ganho",
    ]);
    expect([...EXECUTION_STAGE_ORDER]).toEqual([
      "pedido_confirmado", "liberacao_financeira", "liberacao_medidas", "projeto",
      "producao_a_iniciar", "producao_em_andamento", "producao_finalizada",
      "aguardando_liberacao", "liberado", "agenda_entrega", "em_transporte",
      "instalacao_a_iniciar", "instalacao_em_andamento", "instalacao_finalizada",
      "entrega_obra", "pos_venda", "concluido",
    ]);
    expect([...SUPPORT_STAGE_ORDER]).toEqual([
      "chamado_cliente", "agendamento_assistencia", "execucao_assistencia",
      "relatorio_assistencia", "feedback_cliente", "fechamento_assistencia",
    ]);
    expect([...PARTNER_STAGE_ORDER]).toEqual([
      "parceiro_identificado", "contato", "qualificacao", "proposta_parceria",
      "negociacao", "parceiro_ativo", "inativo",
    ]);
    expect([...AQUECIMENTO_STAGE_ORDER]).toEqual([
      "aquecimento_lead", "aquecimento_cliente", "aquecimento_nao_lead",
    ]);
    expect([...SCOUT_STAGE_ORDER]).toHaveLength(7);
  });

  it("nunca expõe uma sentinela como etapa configurável", () => {
    expect(SENTINEL_STAGES.size).toBeGreaterThan(0);
    for (const pipeline of ALL_PIPELINES) {
      const keys = pipelineStages(pipeline).map((stage) => stage.key);
      for (const sentinel of SENTINEL_STAGES) {
        expect(keys, `${pipeline} não pode listar a sentinela ${sentinel}`).not.toContain(sentinel);
      }
    }
  });

  it("classifica sentinelas e etapas terminais", () => {
    expect(isSentinelStage("aquecimento_retomado")).toBe(true);
    expect(isSentinelStage("transferido_execucao")).toBe(true);
    expect(isSentinelStage("novo")).toBe(false);
    expect(isSentinelStage(null)).toBe(false);
    expect([...TERMINAL_DEAL_STAGES].sort()).toEqual(["entregue", "ganho", "perdido"]);
    expect([...TERMINAL_RELATIONSHIP_STAGES].sort()).toEqual(["aquecimento_retomado", "inativo", "parceiro_ativo"]);
    expect([...TERMINAL_WORK_STAGES].sort()).toEqual(["cancelado", "concluido", "fechamento_assistencia"]);
  });

  it("mantém o catálogo gerado do frontend sincronizado com a fonte única", () => {
    expect(() =>
      execFileSync(process.execPath, ["scripts/pipeline-stages.mjs", "--check"], {
        cwd: FRONTEND_DIR,
        stdio: "pipe",
      }),
    ).not.toThrow();
  });
});
