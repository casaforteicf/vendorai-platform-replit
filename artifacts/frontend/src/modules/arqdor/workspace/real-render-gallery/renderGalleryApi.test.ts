import { afterEach, expect, it, vi } from "vitest";
import { adjustRender, approveRender, fetchRenderGallery, sendRenderToSpecification } from "./renderGalleryApi";

const payload = {projectId:"A", renderId:"one", extractObjects:true, preservePrompt:true};
function mock(body:unknown){
  vi.stubGlobal("localStorage",{getItem:()=>null});
  const fetchMock = vi.fn(async (_url:string,_init:RequestInit)=>new Response(JSON.stringify(body)));
  vi.stubGlobal("fetch",fetchMock);
  return fetchMock;
}
afterEach(()=>{vi.unstubAllGlobals()});

it("filtra projeto, versão sem id, aprovação revogada e arquivo ausente",async()=>{
  const row = {project_id:"A",id:"one",display_url:"/img",status:"concluido",version_tag:"approved"};
  const fetchMock=mock({project_id:"A",versions:[row,{...row,id:""},{...row,project_id:"B"},
    {...row,id:"two",approved_at:"today"},{...row,id:"three",approved_at:"today",file_available:false}]});
  const result=await fetchRenderGallery("A");
  expect(fetchMock.mock.calls[0][0]).toBe("/api/arch/ai-renders?project_id=A");
  expect(result.data?.items.map(i=>[i.id,i.status])).toEqual([["three","failed"],["two","approved"],["one","completed"]]);
});
it("rejeita resposta de outro projeto",async()=>{
  mock({project_id:"B",versions:[]});
  expect((await fetchRenderGallery("A")).error).toBeTruthy();
});
it("envia ajuste no contrato da API",async()=>{
  const request=mock({render_id:"two",status:"queued"});
  const result=await adjustRender("one",{prompt:"clarear",mode:"improve",preserveGeometry:true,preserveCamera:true,createNewVersion:true},"A");
  expect(JSON.parse(String(request.mock.calls[0][1].body))).toMatchObject({projectId:"A",ajuste_prompt:"clarear"});
  expect(result.data?.parentRenderId).toBe("one");
});
it("exige confirmação da versão selecionada",async()=>{
  mock({success:true,render_id:"two",approved_at:"today"});
  expect((await approveRender(payload)).error).toBeTruthy();
  mock({success:true,render_id:"one",project_id:"A",approved_at:"today",status:"concluido",result_image_url:"/img"});
  expect((await approveRender(payload)).data?.status).toBe("approved");
  expect((await sendRenderToSpecification(payload)).data?.ok).toBe(true);
  mock({success:true,render_id:"one",project_id:"A",approved_at:null});
  expect((await sendRenderToSpecification(payload)).error).toBeTruthy();
});
