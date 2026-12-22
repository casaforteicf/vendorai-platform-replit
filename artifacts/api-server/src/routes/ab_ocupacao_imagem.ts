import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { Router, type IRouter } from "express";
import { and, eq } from "drizzle-orm";
import { z } from "zod/v4";
import { abOcupacaoDiariaTable } from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import { interpretarOcupacaoImagem } from "../lib/ab/ocupacao-imagem.js";
import { gerarBriefingsPadrao } from "../services/briefing-automatico.js";

const router: IRouter = Router();

/**
 * Ocupação por imagem — prévia e confirmação.
 *
 * A prévia lê a imagem e NÃO grava. A confirmação nunca sobrescreve previsão
 * existente sem `sobrescrever=true`; quando sobrescreve, campo nulo do
 * documento não apaga o valor já confirmado (COALESCE), porque nulo é
 * "não informado", não zero.
 */

const numero = z.number().int().min(0).max(100000).nullable();

const corpoPrevia = z.object({
  imagemBase64: z.string().min(100).max(20_000_000),
  nomeArquivo: z.string().trim().min(1).max(255),
}).strict();

const linhaGravavel = z.object({
  data: z.iso.date(),
  adultos: numero.optional(),
  criancas: numero.optional(),
  uh: numero.optional(),
  chegadas: numero.optional(),
  saidas: numero.optional(),
  funcionarios: numero.optional(),
  eventos: numero.optional(),
  visitantes: numero.optional(),
  dayUse: numero.optional(),
  passantes: numero.optional(),
  jantarExtra: numero.optional(),
  total: numero.optional(),
  observacao: z.string().trim().max(300).nullable().optional(),
});

const corpoGravacao = z.object({
  linhas: z.array(linhaGravavel).min(1).max(60),
  sobrescrever: z.boolean().optional().default(false),
  /** Recalcula café/almoço/jantar do período; padrão true na importação. */
  sobrescreverBriefings: z.boolean().optional().default(true),
  origemArquivo: z.string().trim().max(255).optional(),
}).strict();

function statusHttp(erro: unknown): number {
  const status = (erro as { status?: unknown } | null)?.status;
  return typeof status === "number" && status >= 400 && status <= 599 ? status : 422;
}

// POST /tenants/:tenantId/ab/ocupacao/importar-imagem/previa
router.post("/tenants/:tenantId/ab/ocupacao/importar-imagem/previa", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const parsed = corpoPrevia.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Imagem inválida", fields: camposInvalidos(parsed.error) });

  let buffer: Buffer;
  try {
    buffer = Buffer.from(parsed.data.imagemBase64.replace(/^data:image\/[a-z+]+;base64,/, ""), "base64");
  } catch {
    return res.status(422).json({ error: "Base64 inválido." });
  }

  try {
    const resultado = await interpretarOcupacaoImagem(tenantId, { buffer, nomeArquivo: parsed.data.nomeArquivo });
    const somatorio = resultado.linhas.reduce((soma, linha) => soma + (linha.adultos ?? 0) + (linha.criancas ?? 0), 0);
    return res.json({
      ...resultado,
      resumo: {
        linhas: resultado.linhas.length,
        pessoas: somatorio,
        pico: resultado.linhas.reduce((maior, linha) => Math.max(maior, (linha.adultos ?? 0) + (linha.criancas ?? 0)), 0),
        diasComZero: resultado.linhas.filter((linha) => (linha.adultos ?? null) === 0 && (linha.criancas ?? null) === 0).length,
      },
      gravado: false,
    });
  } catch (erro) {
    console.error("[ab-ocupacao-imagem] previa", erro);
    return res.status(statusHttp(erro)).json({ error: erro instanceof Error ? erro.message : "Não foi possível ler a imagem." });
  }
});

// POST /tenants/:tenantId/ab/ocupacao/importar-imagem
router.post("/tenants/:tenantId/ab/ocupacao/importar-imagem", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const parsed = corpoGravacao.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Ocupação inválida", fields: camposInvalidos(parsed.error) });
  if (new Set(parsed.data.linhas.map((linha) => linha.data)).size !== parsed.data.linhas.length) {
    return res.status(422).json({ error: "Datas duplicadas no lote." });
  }

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      let gravadas = 0;
      const preservadas: string[] = [];
      for (const linha of parsed.data.linhas) {
        const [existente] = await tx
          .select()
          .from(abOcupacaoDiariaTable)
          .where(and(eq(abOcupacaoDiariaTable.tenantId, tenantId), eq(abOcupacaoDiariaTable.data, linha.data)));

        if (existente && !parsed.data.sobrescrever) {
          preservadas.push(linha.data);
          continue;
        }

        const escolher = (novo: number | null | undefined, atual: number | null | undefined) =>
          novo === null || novo === undefined ? atual ?? null : novo;

        const valores = {
          adultos: escolher(linha.adultos, existente?.adultos),
          criancas: escolher(linha.criancas, existente?.criancas),
          uh: escolher(linha.uh, existente?.uh),
          chegadas: escolher(linha.chegadas, existente?.chegadas),
          saidas: escolher(linha.saidas, existente?.saidas),
          funcionarios: escolher(linha.funcionarios, existente?.funcionarios),
          eventos: escolher(linha.eventos, existente?.eventos),
          visitantes: escolher(linha.visitantes, existente?.visitantes),
          dayUse: escolher(linha.dayUse, existente?.dayUse),
          passantes: escolher(linha.passantes, existente?.passantes),
          jantarExtra: escolher(linha.jantarExtra, existente?.jantarExtra),
          origem: "importacao" as const,
          atualizadoPor: req.user?.sub ?? null,
          updatedAt: new Date(),
        };

        if (existente) {
          await tx.update(abOcupacaoDiariaTable)
            .set(valores)
            .where(and(eq(abOcupacaoDiariaTable.tenantId, tenantId), eq(abOcupacaoDiariaTable.data, linha.data)));
        } else {
          await tx.insert(abOcupacaoDiariaTable).values({ tenantId, data: linha.data, ...valores });
        }
        gravadas += 1;
      }
      return { gravadas, preservadas };
    });

    let briefings = null;
    let briefingErro: string | null = null;
    try {
      briefings = await gerarBriefingsPadrao(tenantId, parsed.data.linhas.map((linha) => linha.data), { sobrescrever: parsed.data.sobrescreverBriefings });
    } catch (erro) {
      console.error("[ab-ocupacao-imagem] briefing automatico", erro);
      briefingErro = "A ocupação foi gravada, mas o briefing automático falhou; gere em Planejamento mensal.";
    }

    return res.json({
      ...resultado,
      briefings,
      briefingErro,
      origemArquivo: parsed.data.origemArquivo ?? null,
      mensagem: resultado.preservadas.length > 0
        ? `${resultado.gravadas} dia(s) gravado(s); ${resultado.preservadas.length} preservado(s) por já existirem.`
        : `${resultado.gravadas} dia(s) gravado(s).`,
    });
  } catch (erro) {
    console.error("[ab-ocupacao-imagem] gravar", erro);
    return res.status(500).json({ error: "Não foi possível gravar a ocupação importada." });
  }
});

export default router;
