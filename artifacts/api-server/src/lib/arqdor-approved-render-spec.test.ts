import {expect,it,vi} from "vitest";
import {syncApprovedRenderSpecifications} from "./arqdor-approved-render-spec.js";
const client=vi.hoisted(()=>({query:vi.fn(),release:vi.fn()}));
vi.mock("@workspace/db",()=>({pool:{connect:async()=>client}}));
const run=()=>syncApprovedRenderSpecifications({tenantId:"t",renderId:"r"});
it("ignora etiqueta antiga sem aprovação vigente",async()=>{
  client.query.mockResolvedValueOnce({}).mockResolvedValueOnce({rows:[{project_id:"p",version_tag:"approved"}]});
  expect((await run()).reason).toBe("render-nao-aprovado");
});
it("mantém o acabamento mais recente e evita duplicar no reenvio",async()=>{
  const inserted:unknown[]=[];
  client.query.mockImplementation(async(sql:string,args:unknown[])=>{
    if(sql.includes("FOR UPDATE"))return {rows:[{project_id:"p",approved_at:new Date()}]};
    if(sql.includes("WITH RECURSIVE"))return {rows:["Carvalho","Pinho"].map(material_name=>({material_name,selection_metadata:[{surfaceKey:"a"}]}))};
    if(sql.includes("SELECT id FROM arch_spec"))return {rows:inserted};
    if(sql.includes("INSERT INTO"))inserted.push(args);
    return {};
  });
  expect((await run()).created).toBe(1);
  expect((await run()).created).toBe(0);
  expect(inserted[0]).toContain("Carvalho");
});
