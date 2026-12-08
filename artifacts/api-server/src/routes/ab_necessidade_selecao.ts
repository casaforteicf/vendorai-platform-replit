import { Router, type IRouter } from "express";
import { z } from "zod/v4";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import { calcularNecessidadeDoPeriodo } from "../lib/ab/necessidade-cardapio.js";

const router: IRouter = Router();

const dataISO = z.iso.date();
const SERVICOS = ["cafe_manha", "lanche_manha", "almoco", "lanche_tarde", "jantar", "refeitorio", "evento", "outro"] as const;

/**
 * Necessidade das ocorrências escolhidas explicitamente (data + serviço).
 *
 * Existe separado de `/planejamento/necessidades` (que trabalha por intervalo
 * de datas) porque o fluxo "Revisar datas e serviços" precisa incluir a ceia de
 * 24/12 e o almoço de 25/12 **sem** o café da manhã. Com intervalo de datas o
 * café entraria junto.
 *
 * Limite conhecido: este cálculo usa `lib/ab/necessidade-cardapio.ts` e **não**
 * considera itens "comprados de fornecedor" (que o cálculo por intervalo passou
 * a somar). Enquanto os dois motores não forem unificados, a compra da seleção
 * pode ficar menor que a do intervalo nesses itens — registrado em AB-51.
 */
router.post("/tenants/:tenantId/ab/planejamento/necessidades-selecao", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });

  const entrada = z
    .object({
      ocorrencias: z
        .array(z.object({ data: dataISO, servico: z.enum(SERVICOS) }).strict())
        .min(1)
        .max(200),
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
    return res.json({ ...resultado, metodoCalculo: "porcoes_por_pax" });
  } catch (erro) {
    console.error("[ab-necessidade-selecao]", erro);
    return res.status(500).json({ error: "Não foi possível calcular as necessidades da seleção" });
  }
});

export default router;
