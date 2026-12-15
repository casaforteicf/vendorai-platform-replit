import type {
  AdjustRenderPayload,
  ApiResult,
  ApproveRenderPayload,
  RenderGalleryItem,
  RenderGalleryResponse,
  SendToSpecificationPayload,
} from "./renderGalleryTypes";
import { getAuthHeaders } from "./renderGalleryUtils";

const jsonHeaders = () => ({
  "Content-Type": "application/json",
  ...getAuthHeaders(),
});

async function parseResponse<T>(response: Response): Promise<ApiResult<T>> {
  const text = await response.text();
  let payload: any = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    return { error: `Erro HTTP ${response.status}` };
  }

  if (!response.ok || payload?.success === false) {
    return {
      error: payload?.message || payload?.error || `Erro HTTP ${response.status}`,
    };
  }

  return { data: payload as T };
}

async function request(url:string, init:RequestInit):Promise<ApiResult<any>> {
  try {
    return await parseResponse<any>(await fetch(url,{...init,cache:"no-store",signal:AbortSignal.timeout(45000)}));
  } catch {
    return {error:"Sem confirmação do servidor. Atualize a galeria antes de repetir a ação."};
  }
}

export async function fetchRenderGallery(projectId:string):Promise<ApiResult<RenderGalleryResponse>> {
  if (!projectId.trim()) return {error:"Selecione um projeto."};
  const result=await request("/api/arch/ai-renders?"+new URLSearchParams({project_id:projectId}),{headers:getAuthHeaders()});
  if(result.error) return {error:result.error};
  const body=result.data;
  if(body?.project_id!==projectId || !Array.isArray(body.versions))
    return {error:"A galeria recebida não corresponde ao projeto selecionado."};
  const items:RenderGalleryItem[]=body.versions.filter((v:any)=>v?.project_id===projectId && typeof v.id==="string" && v.id.trim())
    .map(normalizeRenderItem).reverse();
  return {data:{items,total:items.length}};
}

export async function adjustRender(renderId:string,payload:AdjustRenderPayload,projectId:string):Promise<ApiResult<RenderGalleryItem>>{
  const result=await request("/api/arch/ai-render/"+encodeURIComponent(renderId)+"/adjust",{
    method:"POST",headers:jsonHeaders(),body:JSON.stringify({...payload,projectId,ajuste_prompt:payload.prompt,
      material_name:payload.materialChanges?.length===1?payload.materialChanges[0].toMaterial:undefined})
  });
  if(result.error)return {error:result.error};
  if(!result.data?.render_id || result.data.render_id===renderId)return {error:"A nova versão não foi confirmada."};
  return {data:normalizeRenderItem({...result.data,project_id:projectId,parent_render_id:renderId})};
}

export async function approveRender(payload:ApproveRenderPayload):Promise<ApiResult<RenderGalleryItem>> {
  const result=await request("/api/arch/ai-render/"+encodeURIComponent(payload.renderId)+"/approve",{
    method:"POST",headers:jsonHeaders(),body:JSON.stringify(payload)
  });
  if(result.error)return {error:result.error};
  if(result.data?.render_id!==payload.renderId || !result.data.approved_at)
    return {error:"A aprovação da imagem selecionada não foi confirmada."};
  return {data:normalizeRenderItem({...result.data,project_id:payload.projectId})};
}

export async function sendRenderToSpecification(payload:SendToSpecificationPayload):Promise<ApiResult<{ok:boolean}>> {
  const result=await request("/api/arch/ai-render/"+encodeURIComponent(payload.renderId)+"/send-to-specification",{
    method:"POST",headers:jsonHeaders(),body:JSON.stringify(payload)
  });
  if(result.error)return {error:result.error};
  const row=result.data;
  if(!row?.success || row.project_id!==payload.projectId || row.render_id!==payload.renderId || !row.approved_at)
    return {error:"Versão aprovada não confirmada. Atualize a galeria."};
  return {data:{ok:true}};
}

export function normalizeRenderItem(raw:any):RenderGalleryItem {
  const image=raw.display_url || raw.result_image_url || raw.imageUrl || "";
  const ready=raw.status==="concluido" || raw.status==="completed";
  const failed=["erro","failed","falhou","error","cancelado"].includes(raw.status);
  const status=failed?"failed":ready ? (!image||raw.file_available===false?"failed":raw.approved_at?"approved":"completed")
    :raw.status==="queued"?"queued":"processing";
  return {
    id:String(raw.id||raw.render_id||""),projectId:String(raw.project_id||raw.projectId||""),
    ambienteId:raw.ambiente_id??null,cenaId:raw.scene_id??null,parentRenderId:raw.parent_render_id??null,
    kind:raw.parent_render_id?"variation":"original",status,
    title:[raw.scene_name||raw.ambiente||"Render",raw.version_number?"V"+raw.version_number:""].filter(Boolean).join(" · "),
    prompt:raw.prompt??null,imageUrl:status==="approved"||status==="completed"?image:"",
    createdAt:raw.created_at||new Date().toISOString(),engine:raw.motor??null,materialChanges:[],metadata:raw
  };
}
