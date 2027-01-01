import { it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  classify,
  identity,
  fromEvents,
  places,
  maps,
  normalizePlan,
  sameCompany,
  matchesRegion,
} from "./vendi-mission-policy.js";
import { searchProspectorCompanies } from "./prospector-company-search.js";
import { executeVendiMission } from "./vendi-mission-supervisor.js";
const state = vi.hoisted(() => ({
  mission: {} as any,
  events: [] as any[],
  crm: [] as any[],
  execute: vi.fn(),
  fleet: vi.fn(),
  model: vi.fn(),
}));
vi.mock("../lib/ai-gateway.js", () => ({ callOpenAI: state.model }));
vi.mock("../lib/logger.js", () => ({ logger: {} }));
vi.mock("./omnichannel.js", () => ({ sendDirectWhatsAppMessage: vi.fn() }));
vi.mock("./browser-fleet.js", () => ({ browserFleetStatus: state.fleet }));
vi.mock("./vendi-tool-registry.js", () => ({
  listVendiTools: () => [{ id: places }, { id: maps }],
  getVendiTool: (id: string) => ({
    id,
    risk: "low",
    mutates: false,
    externalEffect: false,
  }),
  executeVendiTool: state.execute,
}));
vi.mock("drizzle-orm", () => ({
  and:
    (...xs: any[]) =>
    (r: any) =>
      xs.every((f) => !f || f(r)),
  eq: (k: string, v: any) => (r: any) => r[k] === v,
  gte: (k: string, v: any) => (r: any) => r[k] >= v,
  isNull: () => () => true,
  asc: vi.fn(),
  desc: vi.fn(),
}));
vi.mock("@workspace/db", () => {
  const table = () => new Proxy({}, { get: (_, k) => k });
  const missions = table(),
    events = table(),
    leads = table();
  const db = {
    select: () => ({
      from: (t: any) => ({
        where: (test: any) => {
          const rows = (
            t === missions
              ? [state.mission]
              : t === events
                ? state.events
                : state.crm
          ).filter(test);
          return Object.assign(rows, {
            orderBy: () => rows,
            limit: (n: number) => rows.slice(0, n),
          });
        },
      }),
    }),
    insert: () => ({
      values: (v: any) => state.events.push({ ...v, createdAt: new Date() }),
    }),
    update: () => ({
      set: (v: any) => ({
        where: (test: any) => {
          const ok = test(state.mission);
          if (ok) state.mission = { ...state.mission, ...v };
          return { returning: () => (ok ? [state.mission] : []) };
        },
      }),
    }),
  };
  return {
    db,
    vendiMissionsTable: missions,
    vendiMissionEventsTable: events,
    leadsTable: leads,
    usersTable: table(),
    notificationsTable: table(),
  };
});
const input = {
  atividade: "agências de viagens",
  localidade: "Rio Grande do Sul",
};
const step = { toolId: places, input, reason: "buscar" };
const row = {
  nomeEmpresa: "Teste",
  telefone: "51999999999",
  endereco: "Rua A 1, Iraí - RS",
  city: "Iraí",
  state: "RS",
  placeId: "id1",
};
const run = () => executeVendiMission({ tenantId: "a", missionId: "m" });
beforeEach(() => {
  vi.stubEnv("GOOGLE_PLACES_API_KEY", "fake");
  state.mission = {
    id: "m",
    tenantId: "a",
    objective: "agencias de viagens no rio grande do sul",
    status: "planning",
    plan: [step],
  };
  state.events = [];
  state.crm = [];
  state.model.mockReset();
  state.fleet.mockReturnValue([{ configured: true, coolingDown: false }]);
  state.execute.mockReset().mockResolvedValue({
    result: { ok: true, data: { results: [row], query: "RS" } },
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it.each([
  [403, "authorization"],
  [401, "authentication"],
  [429, "quota"],
  [503, "temporary"],
  ["BILLING_DISABLED", "billing"],
  ["SERVICE_DISABLED", "configuration"],
  ["timeout", "temporary"],
])("classifica %s", (v, expected) =>
  expect(classify(String(v))).toBe(expected),
);
it("preserva municípios e paginação", () => {
  const alt = {
    ...step,
    toolId: maps,
    input: { atividade: "agencia de viagem", localidade: "RS" },
  };
  expect(
    normalizePlan(
      [
        step,
        alt,
        { ...step, input: { ...input, localidade: "Iraí" } },
        { ...step, input: { ...input, pageToken: "next" } },
      ],
      "",
    ).length,
  ).toBe(3);
  expect(matchesRegion("Iraí - RS", "Irai")).toBe(true);
});
it("não une nomes sem evidência e respeita CNPJs distintos", () => {
  expect(sameCompany({ name: "X" }, { name: "X" })).toBe(false);
  expect(
    sameCompany(
      { name: "A", phone: "51999999999", cnpj: "11111111111111" },
      { name: "A", phone: "51999999999", cnpj: "22222222222222" },
    ),
  ).toBe(false);
});
it("extrai só o motivo público do erro", async () => {
  const fetch = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        error: {
          message: "private",
          details: [{ reason: "BILLING_DISABLED" }],
        },
      }),
      { status: 403 },
    ),
  );
  vi.stubGlobal("fetch", fetch);
  await expect(searchProspectorCompanies(input)).rejects.toThrow(
    /^Google Places API erro 403 BILLING_DISABLED$/,
  );
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("Places disponível", async () => {
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(
        JSON.stringify({
          places: [{ displayName: { text: "Teste" }, id: "id1" }],
        }),
      ),
  );
  expect((await searchProspectorCompanies(input)).results[0]).toMatchObject({
    placeId: "id1",
    nomeEmpresa: "Teste",
  });
});
it("estadual sem nova chamada de modelo", async () => {
  state.mission.plan = [];
  expect((await run()).status).toBe("partial");
  expect(state.model).not.toHaveBeenCalled();
  expect(state.mission.result.companies).toHaveLength(1);
});
it("município com contato e UF", async () => {
  state.mission.objective = "Iraí";
  state.mission.plan = [{ ...step, input: { ...input, localidade: "Iraí" } }];
  expect((await run()).status).toBe("completed");
});
it("retoma a sequência do incidente sem repetir busca e sem perder resultados", async () => {
  state.mission.plan = [...Array(3).fill({ ...step, toolId: maps }), step];
  for (let i = 0; i < 4; i++) {
    state.events.push({
      tenantId: "a",
      missionId: "m",
      createdAt: new Date(),
      sequence: i * 2 + 1,
      type: "error",
      toolId: places,
      input,
      error: "Google Places API erro 403",
    });
    if (i < 3)
      state.events.push({
        tenantId: "a",
        missionId: "m",
        createdAt: new Date(),
        sequence: i * 2 + 2,
        type: "tool_result",
        status: "executed",
        toolId: maps,
        input,
        output: { ok: true, stepIndex: i, data: { results: [row] } },
      });
  }
  expect((await run()).status).toBe("partial");
  await run();
  expect(state.execute).not.toHaveBeenCalled();
  expect(fromEvents(state.events)).toHaveLength(1);
  expect(state.mission.result.companies).toHaveLength(1);
});
it.each([403, 429])("não insiste após %i", async (status) => {
  state.execute.mockRejectedValue(Error("Google Places API erro " + status));
  await run();
  await run();
  expect(state.execute).toHaveBeenCalledTimes(1);
});
it("timeout e sucesso na segunda tentativa", async () => {
  state.execute.mockRejectedValueOnce(Error("timeout"));
  await run();
  expect(state.execute).toHaveBeenCalledTimes(2);
});
it("falha temporária limitada", async () => {
  state.execute.mockRejectedValue(Error("Google Places API erro 503"));
  await run();
  await run();
  expect(state.execute).toHaveBeenCalledTimes(2);
});
it("credencial ausente e sem alternativa", async () => {
  vi.stubEnv("GOOGLE_PLACES_API_KEY", "");
  expect((await run()).status).toBe("needs_intervention");
  expect(state.execute).not.toHaveBeenCalled();
});
it("worker indisponível", async () => {
  state.mission.plan = [{ ...step, toolId: maps }];
  state.fleet.mockReturnValue([]);
  expect((await run()).status).toBe("needs_intervention");
  expect(state.execute).not.toHaveBeenCalled();
});
it("fallback apenas no CRM do tenant", async () => {
  state.crm = [
    { ...row, category: "Agência de viagens", tenantId: "a" },
    {
      ...row,
      nomeEmpresa: "Outro",
      category: "Agência de viagens",
      tenantId: "b",
    },
  ];
  state.execute.mockRejectedValue(Error("Google Places API erro 403"));
  expect((await run()).status).toBe("partial");
  expect(state.mission.result.companies.map((r: any) => r.name)).toEqual([
    "Teste",
  ]);
});
it("não executa outro tenant", async () => {
  state.mission.tenantId = "b";
  await expect(run()).rejects.toThrow("VENDI_MISSION_NOT_FOUND");
});
it("não duplica execução concorrente", async () => {
  await Promise.allSettled([run(), run()]);
  expect(state.execute).toHaveBeenCalledTimes(1);
});
it("mesmos dados em ordens distintas", () =>
  expect(identity("crm", { a: 1, b: 2 })).toBe(
    identity("crm", { b: 2, a: 1 }),
  ));

it("não retoma busca ativa nem plano com escrita abandonado", async () => {
  state.mission.status = "running";
  state.mission.updatedAt = new Date();
  expect((await run()).status).toBe("running");
  state.mission.updatedAt = new Date(0);
  state.mission.plan.push({ ...step, toolId: "omnichannel.send" });
  expect((await run()).status).toBe("running");
  expect(state.execute).not.toHaveBeenCalled();
});
it("apenas uma retomada simultânea assume a pesquisa interrompida", async () => {
  state.mission.status = "running";
  state.mission.updatedAt = new Date(0);
  const attempts = await Promise.allSettled([run(), run()]);
  expect(attempts.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(state.execute).toHaveBeenCalledTimes(1);
  expect(state.mission.status).toBe("partial");
});
it("não repete chamada que ficou sem confirmação após queda", async () => {
  state.mission.status = "running";
  state.mission.updatedAt = new Date(0);
  state.events = [
    {
      type: "tool_start",
      toolId: places,
      sequence: 1,
      tenantId: "a",
      missionId: "m",
      input,
      createdAt: new Date(0),
    },
  ];
  expect((await run()).status).toBe("needs_intervention");
  expect(state.execute).not.toHaveBeenCalled();
});
it("respeita saldo de resultados na página seguinte", async () => {
  state.mission.plan = [{ ...step, input: { ...input, maxResults: 25 } }];
  state.execute.mockResolvedValueOnce({
    result: {
      ok: true,
      data: { results: [row], nextPageToken: "next", query: "RS" },
    },
  });
  await run();
  expect(state.execute.mock.calls[1]?.[2]).toMatchObject({
    pageToken: "next",
    maxResults: 5,
  });
  expect(state.mission.result.covered).toEqual(["RS"]);
});
