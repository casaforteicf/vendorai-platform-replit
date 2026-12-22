import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { createHash } from "node:crypto";
import { Router, type IRouter } from "express";
import { and, eq, or } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abEquipamentosTable,
  abFichaEquipamentosTable,
  abFichaInsumosTable,
  abFichasTecnicasTable,
  insumosTable,
} from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import { interpretarReceitaPdf } from "../lib/ab/receita-pdf.js";
import { chaveInsumo } from "./restaurante_importacao.js";

const router: IRouter = Router();

/**
 * Receita por PDF — prévia com IA e gravação somente após revisão.
 *
 * A prévia NÃO grava nada. A gravação exige rendimento e ao menos um insumo
 * com quantidade por porção; a ficha nasce `pendente` e só é validada pelo
 * responsável técnico no fluxo existente (`POST /fichas-tecnicas/:id/validar`).
 * Ficha já `validada` não é sobrescrita sem `sobrescreverValidada`.
 */

const corpoPrevia = z.object({
  arquivoBase64: z.string().min(100).max(20_000_000),
  nomeArquivo: z.string().trim().min(1).max(255),
}).strict();

const insumoGravavel = z.object({
  nome: z.string().trim().min(1).max(200),
  unidadeBase: z.enum(["g", "ml", "un"]),
  quantidadePorPorcao: z.number().finite().positive(),
  fatorCorrecao: z.number().finite().positive().default(1),
  observacao: z.string().trim().max(500).nullable().optional(),
});

const equipamentoGravavel = z.object({
  nome: z.string().trim().min(1).max(200),
  programa: z.string().trim().max(200).nullable().optional(),
  temperaturaC: z.number().finite().nullable().optional(),
  tempoMin: z.number().finite().nonnegative().nullable().optional(),
  observacao: z.string().trim().max(500).nullable().optional(),
});

const corpoGravacao = z.object({
  receita: z.object({
    nome: z.string().trim().min(1).max(120),
    codigo: z.string().trim().max(20).nullable().optional(),
    categoria: z.string().trim().max(80).nullable().optional(),
    descricao: z.string().trim().max(2000).nullable().optional(),
    rendimentoPorcoes: z.number().finite().positive(),
    pesoFinalG: z.number().finite().positive().nullable().optional(),
    pesoPorcaoG: z.number().finite().positive().nullable().optional(),
    modoPreparo: z.string().trim().max(20000).nullable().optional(),
    observacoes: z.string().trim().max(4000).nullable().optional(),
    ingredientes: z.array(insumoGravavel).min(1).max(200),
    equipamentos: z.array(equipamentoGravavel).max(50).default([]),
  }),
  documentoOriginal: z.string().trim().min(1).max(500),
  origemHash: z.string().regex(/^[a-f0-9]{64}$/),
  sobrescreverValidada: z.boolean().optional().default(false),
}).strict();

function hojeISO(): string {
  const agora = new Date();
  return new Date(agora.getTime() - agora.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function statusHttp(erro: unknown): number {
  const status = (erro as { status?: unknown } | null)?.status;
  return typeof status === "number" && status >= 400 && status <= 599 ? status : 422;
}

// POST /tenants/:tenantId/ab/receitas/importar-pdf/previa
router.post("/tenants/:tenantId/ab/receitas/importar-pdf/previa", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const parsed = corpoPrevia.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Arquivo inválido", fields: camposInvalidos(parsed.error) });

  let buffer: Buffer;
  try {
    buffer = Buffer.from(parsed.data.arquivoBase64.replace(/^data:application\/pdf;base64,/, ""), "base64");
  } catch {
    return res.status(422).json({ error: "Base64 inválido." });
  }
  if (buffer.length === 0) return res.status(422).json({ error: "PDF vazio." });

  try {
    const resultado = await interpretarReceitaPdf(tenantId, { buffer, nomeArquivo: parsed.data.nomeArquivo });
    const hash = createHash("sha256").update(buffer).digest("hex");
    return res.json({
      ...resultado,
      origemHash: hash,
      documentoOriginal: `${parsed.data.nomeArquivo} · ${buffer.length} bytes`,
      gravado: false,
    });
  } catch (erro) {
    console.error("[ab-receita-pdf] previa", erro);
    const mensagem = erro instanceof Error ? erro.message : "Não foi possível ler o PDF.";
    return res.status(statusHttp(erro)).json({ error: mensagem });
  }
});

// POST /tenants/:tenantId/ab/receitas/importar-pdf
router.post("/tenants/:tenantId/ab/receitas/importar-pdf", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const parsed = corpoGravacao.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Receita inválida", fields: camposInvalidos(parsed.error) });

  const dados = parsed.data.receita;
  const pendencias: string[] = [];
  if (!dados.rendimentoPorcoes || dados.rendimentoPorcoes <= 0) {
    pendencias.push("Rendimento em porções é obrigatório.");
  }
  if (dados.ingredientes.length === 0) pendencias.push("Informe ao menos um insumo.");
  if (pendencias.length > 0) {
    return res.status(422).json({ error: pendencias.join(" "), pendencias });
  }

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      // Um insumo não pode entrar duas vezes (nome normalizado).
      const chaves = new Map<string, number>();
      for (const item of dados.ingredientes) {
        const chave = chaveInsumo(item.nome);
        chaves.set(chave, (chaves.get(chave) ?? 0) + 1);
      }
      const duplicados = [...chaves.entries()].filter(([, n]) => n > 1).map(([chave]) => chave);
      if (duplicados.length > 0) return { erro: "duplicado" as const, duplicados };

      const [existente] = await tx
        .select()
        .from(abFichasTecnicasTable)
        .where(and(
          eq(abFichasTecnicasTable.tenantId, tenantId),
          or(
            dados.codigo ? eq(abFichasTecnicasTable.codigo, dados.codigo) : undefined,
            eq(abFichasTecnicasTable.nome, dados.nome),
          ),
        ));
      if (existente && existente.status === "validada" && !parsed.data.sobrescreverValidada) {
        return { erro: "validada" as const, fichaId: existente.id };
      }

      const documento = `${parsed.data.documentoOriginal} · sha256:${parsed.data.origemHash.slice(0, 16)}`;
      const valores = {
        nome: dados.nome,
        codigo: dados.codigo ?? null,
        categoria: dados.categoria ?? null,
        descricao: dados.descricao ?? null,
        rendimentoPorcoes: String(dados.rendimentoPorcoes),
        pesoFinalG: dados.pesoFinalG === null || dados.pesoFinalG === undefined ? null : String(dados.pesoFinalG),
        pesoPorcaoG: dados.pesoPorcaoG === null || dados.pesoPorcaoG === undefined ? null : String(dados.pesoPorcaoG),
        modoPreparo: dados.modoPreparo ?? null,
        observacoes: dados.observacoes ?? null,
        documentoOriginal: documento,
        autor: req.user?.sub ?? null,
        revisaoEm: hojeISO(),
        // Nunca nasce validada: a IA lê, o responsável técnico valida.
        status: "pendente" as const,
      };

      let fichaId: string;
      if (existente) {
        const [atualizada] = await tx
          .update(abFichasTecnicasTable)
          .set({ ...valores, versao: existente.versao + 1, ativo: true })
          .where(and(eq(abFichasTecnicasTable.tenantId, tenantId), eq(abFichasTecnicasTable.id, existente.id)))
          .returning();
        fichaId = atualizada!.id;
        await tx.delete(abFichaInsumosTable).where(and(
          eq(abFichaInsumosTable.tenantId, tenantId),
          eq(abFichaInsumosTable.fichaId, fichaId),
        ));
        await tx.delete(abFichaEquipamentosTable).where(and(
          eq(abFichaEquipamentosTable.tenantId, tenantId),
          eq(abFichaEquipamentosTable.fichaId, fichaId),
        ));
      } else {
        const [criada] = await tx
          .insert(abFichasTecnicasTable)
          .values({ id: crypto.randomUUID(), tenantId, ativo: true, ...valores })
          .returning();
        fichaId = criada!.id;
      }

      // Insumos: vincula ao catálogo quando o nome bate; senão fica nome livre.
      const catalogo = await tx
        .select({ id: insumosTable.id, nome: insumosTable.nome })
        .from(insumosTable)
        .where(eq(insumosTable.tenantId, tenantId));
      const porChave = new Map(catalogo.map((item) => [chaveInsumo(item.nome), item.id]));

      await tx.insert(abFichaInsumosTable).values(
        dados.ingredientes.map((item, ordem) => ({
          tenantId,
          fichaId,
          insumoId: porChave.get(chaveInsumo(item.nome)) ?? null,
          insumoNome: item.nome,
          unidadeBase: item.unidadeBase,
          quantidadePorPorcao: String(item.quantidadePorPorcao),
          fatorCorrecao: String(item.fatorCorrecao),
          ordem,
          observacao: item.observacao ?? null,
        })),
      );

      // Equipamentos: só vincula o que existe no cadastro; o resto vira pendência.
      const equipamentos = await tx
        .select({ id: abEquipamentosTable.id, nome: abEquipamentosTable.nome })
        .from(abEquipamentosTable)
        .where(and(eq(abEquipamentosTable.tenantId, tenantId), eq(abEquipamentosTable.ativo, true)));
      const porNome = new Map(equipamentos.map((item) => [item.nome.trim().toLowerCase(), item.id]));
      const semCadastro: string[] = [];
      const vinculados = dados.equipamentos.flatMap((item) => {
        const id = porNome.get(item.nome.trim().toLowerCase());
        if (!id) {
          semCadastro.push(item.nome);
          return [];
        }
        return [{
          tenantId,
          fichaId,
          equipamentoId: id,
          programa: item.programa ?? null,
          temperaturaC: item.temperaturaC === null || item.temperaturaC === undefined ? null : String(item.temperaturaC),
          tempoMin: item.tempoMin ?? null,
          observacao: item.observacao ?? null,
        }];
      });
      if (vinculados.length > 0) {
        await tx.insert(abFichaEquipamentosTable).values(vinculados);
      }

      return {
        fichaId,
        criada: !existente,
        pendencias: semCadastro.map((nome) => `Equipamento "${nome}" não cadastrado — vincule manualmente.`),
      };
    });

    if ("erro" in resultado) {
      if (resultado.erro === "duplicado") {
        return res.status(422).json({ error: `Insumo repetido: ${resultado.duplicados.join(", ")}` });
      }
      return res.status(409).json({
        error: "Ficha já validada. Marque a opção de sobrescrever para importar e rebaixar o status para pendente.",
        fichaId: resultado.fichaId,
      });
    }
    return res.status(resultado.criada ? 201 : 200).json(resultado);
  } catch (erro) {
    console.error("[ab-receita-pdf] gravar", erro);
    return res.status(500).json({ error: "Não foi possível gravar a ficha importada." });
  }
});

export default router;
