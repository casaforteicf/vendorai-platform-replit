import { describe, expect, it, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  events: [] as unknown[], execute: vi.fn(), update: vi.fn(), insert: vi.fn(),
  step: { toolId: "crm.leads.list", input: { page: 1 }, reason:"consulta" },
}));
vi.mock("@workspace/db", () => ({
  vendiMissionsTable: {}, vendiMissionEventsTable: {}, notificationsTable:{}, usersTable:{},
  db: {
    select: () => ({from:()=>({where:()=>({
      limit:async()=>[{id:"m",plan:[mocks.step],successCriteria:["consulta"],riskPolicy:"standard"}],
      orderBy:async()=>mocks.events,
    })})}),
    insert:()=>({values:mocks.insert}),
    update:()=>({set:(v:unknown)=>({where:()=>{mocks.update(v);return {returning:async()=>[{id:"m"}]}}})}),
  },
}));
vi.mock("../lib/ai-gateway.js",()=>({callOpenAI:vi.fn()}));
vi.mock("./omnichannel.js",()=>({sendDirectWhatsAppMessage:vi.fn()}));
vi.mock("./vendi-tool-registry.js",()=>({
  getVendiTool:(id:string)=>({id,mutates:id==="write",risk:"low",externalEffect:false}),
  executeVendiTool:mocks.execute,listVendiTools:()=>[],
}));
import { executeVendiMission } from "./vendi-mission-supervisor.js";

describe("Retomada sem chamadas externas",()=>{
  const mission={tenantId:"tenant",missionId:"m"};
  const result={ok:true,stepIndex:0,data:["registro"]};
  const prior={type:"tool_result",status:"executed",sequence:1,...mocks.step,output:result};
  beforeEach(()=>{vi.clearAllMocks();mocks.events=[];});
  it("inclui resultados anteriores no fechamento sem nova execução",async()=>{
    mocks.events=[prior];
    expect(await executeVendiMission(mission)).toMatchObject({ok:true,result:{outputs:[result]}});
    expect(mocks.execute).not.toHaveBeenCalled();
  });
  it("não declara conclusão se a única fonte foi ignorada",async()=>{
    mocks.execute.mockRejectedValueOnce(new Error("MISSING_CONFIG"));
    expect(await executeVendiMission(mission)).toMatchObject({ok:false,status:"failed"});
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({status:"failed"}));
  });
  it("interrompe a retomada diante de uma escrita divergente",async()=>{
    mocks.events=[{...prior,toolId:"write"}];
    expect(await executeVendiMission(mission)).toMatchObject({ok:false,status:"failed"});
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
