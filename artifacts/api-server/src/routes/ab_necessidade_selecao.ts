import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { Router, type IRouter } from "express";
import { z } from "zod/v4";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import { calcularNecessidadeDoPeriodo } from "../lib/ab/necessidade-planejamento.js";

const router: IRouter = Router();

const dataISO = z.iso.date();
const SERVICOS = ["cafe_manha", "lanche_manha", "almoco", "lanche_tarde", "jantar", "refeitorio", "refeitorio_noite", "evento", "outro"] as const;

/**
 * Necessidade das ocorrências escolhidas explicitamente (data + serviço).
 *
 * Existe separado de `/planejamento/necessidades` (que trabalha por intervalo
 * de datas) porque o fluxo "Revisar datas e serviços" precisa incluir a ceia de
 * 24/12 e o almoço de 25/12 **sem** o café da manhã. Com intervalo de datas o
 * café entraria junto.
 *
 * Usa o MESMO motor do cálculo por intervalo
 * (`lib/ab/necessidade-planejamento.ts`), inclusive itens comprados de
 * fornecedor. A diferença entre as duas rotas é só o filtro: intervalo de datas
 * × seleção explícita de ocorrências (AB-51).
 */
router.post("/tenants/:tenantId/ab/planejamento/necessidades-selecao", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });

  const entrada = z
    .object({
      ocorrencias: z
        .array(z.object({ data: dataISO, servico: z.enum(SERVICOS), cardapioId: z.uuid().optional() }).strict())
        .min(1)
        .max(500),
    })
    .strict()
    .safeParse(req.body ?? {});
  if (!entrada.success) {
    return res.status(422).json({ error: "Seleção inválida", fields: camposInvalidos(entrada.error) });
  }

  try {
    const resultado = await withTenantTx(tenantId, (tx) =>
      calcularNecessidadeDoPeriodo(tx, tenantId, { ocorrencias: entrada.data.ocorrencias }),
    );
    if (entrada.data.ocorrencias.some(o => o.cardapioId && !resultado.dias.some(d =>
      d.data === o.data && d.servico === o.servico && d.cardapioId === o.cardapioId))) {
      return res.status(409).json({error:"Um evento foi alterado ou retirado da operação. Atualize a seleção."});
    }
    return res.json({ ...resultado, metodoCalculo: "porcoes_por_pax" });
  } catch (erro) {
    console.error("[ab-necessidade-selecao]", erro);
    return res.status(500).json({ error: "Não foi possível calcular as necessidades da seleção" });
  }
});

export default router;
