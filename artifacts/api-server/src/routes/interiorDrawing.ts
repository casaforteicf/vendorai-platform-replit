import { Router, type IRouter } from "express"
import { sql } from "drizzle-orm"
import { withTenantTx } from "../lib/tenant-context.js"
import { evaluateTenantActor } from "../lib/arqdor-project-write-guards.js"

const router: IRouter = Router()
router.all("/arq/projects/:id/interior-drawing", async (req,res,next) => {
  res.set("Cache-Control","private, no-store")
  const tenant = req.user?.tenantId
  const actor = req.user?.sub
  const id = String(req.params.id)
  if (!tenant || !actor || !evaluateTenantActor(req.user).allowed)
    return res.sendStatus(403)
  if (req.get("X-Arq-Scope") !== JSON.stringify([tenant,actor,id])) return res.sendStatus(403)
  const write = req.method === "PUT"
  if (!write && req.method !== "GET" && req.method !== "HEAD") return res.sendStatus(405)
  const expected = req.body?.revision
  const raw = req.body?.raw
  if (write) {
    if (!Number.isSafeInteger(expected) || expected < 0 || expected > 2147483646 ||
        typeof raw !== "string") return res.sendStatus(400)
    if (Buffer.byteLength(raw)>16000000) return res.sendStatus(413)
    try {
      const d = JSON.parse(raw)
      if (d?.version !== 1 || d.projectId !== id ||
          (d.interior !== null && d.interior?.projectId !== id) ||
          !d.cabinet || !Array.isArray(d.items) || !Array.isArray(d.layers) ||
          d.items.length > 2000 || d.layers.length > 100) return res.sendStatus(422)
    } catch { return res.sendStatus(422) }
  }
  try {
    const result = await withTenantTx(tenant, async tx => {
      await tx.execute(sql`select set_config('app.arq_actor', ${actor}, true)`)
      const project = await tx.execute(sql`select id from public.arch_projetos
        where tenant_id=${tenant} and id=${id} for key share`)
      if (!project.rows.length) return null
      const where = sql`tenant_id=${tenant} and project_id=${id} and actor_id=${actor}`
      if (req.method==="HEAD") return (await tx.execute(sql`select revision from public.arq_interior_drawings where ${where}`)).rows
      const query = !write ? sql`select raw,revision from public.arq_interior_drawings where ${where}`
        : expected === 0 ? sql`insert into public.arq_interior_drawings(tenant_id,project_id,actor_id,raw)
          values(${tenant},${id},${actor},${raw}) on conflict do nothing returning revision`
        : sql`update public.arq_interior_drawings set raw=${raw},revision=revision+1,updated_at=now()
          where ${where} and revision=${expected} returning revision`
      return (await tx.execute(query)).rows
    })
    if (!result) return res.sendStatus(404)
    if (req.method==="HEAD") return res.set("X-Arq-Drawing","1").status(204).end()
    if (write && !result.length) return res.sendStatus(409)
    return res.json(result[0] ?? {revision:0})
  } catch (e:any) {
    if ([e?.code,e?.cause?.code].includes("42P01")) return res.sendStatus(503)
    next(e)
  }
})
export default router
