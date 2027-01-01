import express from "express";
import request from "supertest";
import { beforeEach, expect, it, vi } from "vitest";
import router from "../routes/vendi.js";
const testDb = vi.hoisted(() => ({
  leads: [] as any[],
  tasks: [] as any[],
  events: [] as any[],
  draft: [] as any[],
}));
vi.mock("../middlewares/auth.js", () => ({
  requireRole: () => (_req: any, _res: any, next: any) => next(),
}));
vi.mock("./vendi-mission-supervisor.js", () => ({
  executeVendiMission: vi.fn(),
}));
vi.mock("./vendi-tool-registry.js", () => ({
  listVendiTools: vi.fn(),
  listVendiToolDomains: vi.fn(),
}));
vi.mock("drizzle-orm", () => ({
  sql: vi.fn(),
  asc: vi.fn(),
  desc: vi.fn(),
  eq: (k: string, v: unknown) => (row: any) => row[k] === v,
  and:
    (...filters: any[]) =>
    (row: any) =>
      filters.every((f) => f(row)),
}));
vi.mock("@workspace/db", () => {
  const table = (rows: any[]) =>
    new Proxy(rows, {
      get: (target, k) => (k in target ? Reflect.get(target, k) : k),
    });
  const events = table(testDb.events),
    leads = table(testDb.leads),
    tasks = table(testDb.tasks),
    draft = table(testDb.draft);
  const tx = {
    execute: vi.fn(),
    select: () => ({
      from: (t: any[]) => ({
        where: (filter: any) => {
          const rows = t.filter(filter);
          return Object.assign(rows, {
            for: () => rows,
            orderBy: () => rows,
            limit: () => rows,
          });
        },
      }),
    }),
    insert: (t: any[]) => ({
      values: (v: any) => {
        const row = { id: "created", ...v };
        t.push(row);
        return {
          returning: () => [{ ...row, name: v.nome, phone: v.telefone }],
        };
      },
    }),
    update: (t: any[]) => ({
      set: (values: any) => ({
        where: (filter: any) =>
          t.filter(filter).forEach((r) => Object.assign(r, values)),
      }),
    }),
  };
  return {
    db: { ...tx, transaction: (fn: any) => fn(tx) },
    vendiMissionsTable: table([
      { tenantId: "a", id: "m", status: "partial", plan: [] },
    ]),
    vendiMissionEventsTable: events,
    leadsTable: leads,
    activitiesTable: tasks,
    campaignsTable: draft,
    usersTable: table([]),
  };
});
const app = express();
app.use(
  express.json(),
  (req, _res, next) => {
    Object.assign(req, { user: { tenantId: "a", sub: "u" } });
    next();
  },
  router,
);
const data = {
  ids: [0],
  revision: 1,
  task: true,
  segment: "Turismo",
  list: "RS",
  strategy: "Revisar",
};
beforeEach(() => {
  for (const rows of Object.values(testDb)) rows.length = 0;
  testDb.events.push({
    tenantId: "a",
    missionId: "m",
    sequence: 1,
    type: "tool_result",
    status: "executed",
    toolId: "prospector.search_companies",
    output: {
      ok: true,
      data: { results: [{ nomeEmpresa: "Teste", telefone: "51999999999" }] },
    },
  });
  testDb.draft.push({ id: "draft", tenantId: "a", status: "rascunho" });
});
it("somente rascunho, tarefa e lead sem disparo", async () => {
  await request(app)
    .post("/vendi/missions/m/crm")
    .send({ ...data, draft: "draft" })
    .expect(200);
  expect(testDb.leads[0]).toMatchObject({
    tenantId: "a",
    agenteDesativado: true,
  });
  expect(testDb.draft[0]).toMatchObject({
    status: "rascunho",
    segmentoFiltro: { leadIds: ["created"] },
  });
  expect(testDb.tasks).toHaveLength(1);
  await request(app).post("/vendi/missions/m/crm").send(data).expect(409);
});
it("ignora duplicata de telefone com DDI", async () => {
  testDb.leads.push({ tenantId: "a", phone: "+55 51 99999-9999" });
  await request(app)
    .post("/vendi/missions/m/crm")
    .send(data)
    .expect(200, { created: 0, skipped: 1 });
  expect(testDb.tasks).toHaveLength(0);
});
it("nega responsável de fora da organização", async () => {
  await request(app)
    .post("/vendi/missions/m/crm")
    .send({ ...data, owner: "outro" })
    .expect(409);
  expect(testDb.leads).toHaveLength(0);
});
it("recupera resultados após nova consulta", async () => {
  for (let i = 0; i < 2; i++) {
    const response = await request(app).get("/vendi/missions/m");
    expect(response.body.companies?.[0].name).toBe("Teste");
  }
});
