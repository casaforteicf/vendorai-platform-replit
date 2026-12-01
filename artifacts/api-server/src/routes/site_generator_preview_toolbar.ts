import { Router, type IRouter } from "express";

const router: IRouter = Router();

function canAccess(req: any, tenantId: string): boolean {
  return req.user?.platformRole === "super_admin" || req.user?.tenantId === tenantId;
}

/**
 * O painel injetado roda dentro do preview. Quando o preview é aberto como
 * documento `blob:` (botão "Abrir em nova aba"), URLs relativas não resolvem —
 * `fetch('/api/...')` falha com TypeError antes de chegar ao servidor e o
 * painel exibia apenas "Não foi possível analisar".
 *
 * Por isso a origem pública é resolvida aqui, no servidor, e injetada de forma
 * absoluta no runtime. Se a origem não puder ser determinada, mantemos o
 * comportamento relativo anterior.
 */
export function resolveToolbarApiBase(raw: string | null | undefined): string {
  try {
    const url = new URL(String(raw ?? ""));
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    return url.origin;
  } catch {
    return "";
  }
}

export function toolbarHtml(tenantId: string, siteId: string, rawApiOrigin = ""): string {
  const apiBase = resolveToolbarApiBase(rawApiOrigin);
  // Serialização segura para contexto de <script>: além de escapar as aspas
  // pelo JSON.stringify, neutraliza `<`/`>` para que um id hostil não consiga
  // fechar a tag e injetar markup.
  const jsonForScript = (value: unknown) => JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  const safeTenant = jsonForScript(tenantId);
  const safeSite = jsonForScript(siteId);
  const safeApiBase = jsonForScript(apiBase);
  return `
<style id="vendorai-site2-toolbar-style">
#vendorai-site2-toolbar{position:fixed;left:16px;right:16px;bottom:16px;z-index:2147483646;font-family:Inter,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#111827}
#vendorai-site2-toolbar .v2bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 12px;border:1px solid rgba(15,23,42,.12);border-radius:14px;background:rgba(255,255,255,.96);box-shadow:0 18px 60px rgba(15,23,42,.18);backdrop-filter:blur(14px)}
#vendorai-site2-toolbar .v2title{font-weight:800;font-size:12px;margin-right:4px;white-space:nowrap}
#vendorai-site2-toolbar .v2score{display:flex;align-items:center;gap:6px;font-size:11px;white-space:nowrap}
#vendorai-site2-toolbar .v2pill{padding:4px 7px;border-radius:999px;background:#f3f4f6;font-weight:700}
#vendorai-site2-toolbar select,#vendorai-site2-toolbar button{height:32px;border:1px solid #d1d5db;border-radius:9px;background:#fff;padding:0 9px;font-size:11px;font-weight:700;color:#111827}
#vendorai-site2-toolbar button{cursor:pointer}
#vendorai-site2-toolbar button:hover{background:#f9fafb}
#vendorai-site2-toolbar .v2ok{color:#047857}.v2bad{color:#b91c1c}.v2muted{color:#6b7280}
#vendorai-site2-toolbar .v2status{font-size:11px;min-width:120px;max-width:min(46vw,380px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#vendorai-site2-versions{display:none;margin-top:8px;max-height:220px;overflow:auto;padding:8px;border:1px solid rgba(15,23,42,.12);border-radius:12px;background:rgba(255,255,255,.98);box-shadow:0 14px 40px rgba(15,23,42,.16)}
#vendorai-site2-versions.open{display:block}
#vendorai-site2-versions .row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px;border-bottom:1px solid #eee;font-size:11px}
#vendorai-site2-versions .row:last-child{border-bottom:0}
@media(max-width:640px){#vendorai-site2-toolbar{left:8px;right:8px;bottom:8px}#vendorai-site2-toolbar .v2bar{gap:7px;padding:8px}#vendorai-site2-toolbar .v2score{width:100%;overflow-x:auto}#vendorai-site2-toolbar .v2status{max-width:100%}}
</style>
<div id="vendorai-site2-toolbar" aria-label="Controles do Site Generator 2.0">
  <div class="v2bar">
    <span class="v2title">Site Generator 2.0</span>
    <span id="v2scores" class="v2score v2muted">Analisando qualidade…</span>
    <select id="v2motion" aria-label="Movimento do site">
      <option value="auto">Automático IA</option>
      <option value="subtle">Sutil</option>
      <option value="dynamic">Dinâmico</option>
      <option value="cinematic">Cinematográfico</option>
      <option value="none">Sem animação</option>
    </select>
    <button type="button" id="v2versionsBtn">Versões</button>
    <button type="button" id="v2refreshBtn">Reanalisar</button>
    <span id="v2status" class="v2status v2muted"></span>
  </div>
  <div id="vendorai-site2-versions"></div>
</div>
<script id="vendorai-site2-toolbar-runtime">(function(){
  var tenantId=${safeTenant},siteId=${safeSite},apiBase=${safeApiBase};
  var token='';try{token=parent.localStorage.getItem('vendorai_token')||localStorage.getItem('vendorai_token')||''}catch(e){}
  var headers={'Content-Type':'application/json'};if(token)headers.Authorization='Bearer '+token;
  var statusEl=document.getElementById('v2status'),scoresEl=document.getElementById('v2scores'),motion=document.getElementById('v2motion'),versionsBox=document.getElementById('vendorai-site2-versions');
  function setStatus(t,ok){statusEl.textContent=t||'';statusEl.title=t||'';statusEl.className='v2status '+(ok===true?'v2ok':ok===false?'v2bad':'v2muted')}
  function pill(label,value){return '<span class="v2pill">'+label+' '+value+'</span>'}
  function sitePath(suffix){return '/tenants/'+encodeURIComponent(tenantId)+'/site-generator/'+encodeURIComponent(siteId)+suffix}
  function apiUrl(path){return apiBase+path}
  async function serverMessage(response){try{var data=await response.json();var message=data&&(data.message||data.error);return typeof message==='string'?message:''}catch(e){return ''}}
  function failureMessage(error,response){
    if(response){var status='HTTP '+response.status+(response.statusText?' '+response.statusText:'');return status}
    if(error&&error.name==='AbortError')return 'tempo esgotado';
    return error&&error.message?String(error.message):'falha de rede'
  }
  async function request(path,init,timeoutMs){
    var controller=typeof AbortController==='function'?new AbortController():null;
    var timer=controller?setTimeout(function(){controller.abort()},timeoutMs||45000):null;
    var options={headers:headers,cache:'no-store'};
    if(init&&init.method)options.method=init.method;
    if(init&&init.body)options.body=init.body;
    if(controller)options.signal=controller.signal;
    try{return await fetch(apiUrl(path),options)}finally{if(timer)clearTimeout(timer)}
  }
  async function fail(response,error){
    var detail=failureMessage(error,response);
    var message=response?await serverMessage(response):'';
    if(message)detail=detail+' — '+message;
    setStatus('Falha na análise: '+detail,false);
    try{console.warn('[Site Generator 2.0] falha ao consultar a análise:',detail)}catch(e){}
  }
  async function loadQa(){setStatus('Analisando…');var response=null;try{
    response=await request(sitePath('/qa'),null,45000);
    if(!response.ok){await fail(response,null);return}
    var d=await response.json(),q=d.qaScorecard||{};
    scoresEl.innerHTML=pill('Design',q.design??'-')+pill('SEO',q.seo??'-')+pill('Mobile',q.mobile??'-')+pill('Perf.',q.performance??'-')+pill('A11y',q.accessibility??'-');
    setStatus(q.approved?'Aprovado para publicar':'Ajustes recomendados',!!q.approved);
    if(d.renderedVisualQa&&d.renderedVisualQa.rendered===false)scoresEl.title='Validação visual renderizada indisponível'+(d.renderedVisualQa.error?': '+d.renderedVisualQa.error:'');
    if(d.director&&d.director.motionLevel&&motion.value==='auto')motion.setAttribute('data-resolved',d.director.motionLevel)
  }catch(error){await fail(response,error)}}
  async function loadVersions(){versionsBox.classList.toggle('open');if(!versionsBox.classList.contains('open'))return;versionsBox.innerHTML='<div class="row">Carregando versões…</div>';var response=null;try{
    response=await request(sitePath('/versions'),null,20000);
    if(!response.ok){versionsBox.innerHTML='<div class="row v2bad">Não foi possível carregar versões ('+response.status+').</div>';return}
    var d=await response.json(),list=d.versions||[];
    if(!list.length){versionsBox.innerHTML='<div class="row">Ainda não há versões anteriores.</div>';return}
    versionsBox.innerHTML=list.map(function(v){return '<div class="row"><span><strong>'+new Date(v.createdAt).toLocaleString('pt-BR')+'</strong><br><span class="v2muted">'+(v.note||v.reason||'versão')+'</span></span><button data-v2restore="'+v.id+'">Restaurar</button></div>'}).join('');
    versionsBox.querySelectorAll('[data-v2restore]').forEach(function(btn){btn.addEventListener('click',async function(){
      if(!confirm('Restaurar esta versão? A versão atual será preservada no histórico.'))return;
      setStatus('Restaurando…');
      var restore=null;
      try{
        restore=await request(sitePath('/versions/'+encodeURIComponent(btn.getAttribute('data-v2restore'))+'/restore'),{method:'POST'},30000);
        if(!restore.ok){await fail(restore,null);return}
        setStatus('Versão restaurada',true);location.reload()
      }catch(error){await fail(restore,error)}
    })})
  }catch(error){versionsBox.innerHTML='<div class="row v2bad">Não foi possível carregar versões: '+failureMessage(error,null)+'.</div>'}}
  motion.addEventListener('change',async function(){setStatus('Aplicando movimento…');var response=null;try{
    response=await request(sitePath('/motion'),{method:'PATCH',body:JSON.stringify({level:motion.value})},20000);
    if(!response.ok){await fail(response,null);return}
    setStatus('Movimento salvo. Use o chat para refinar se quiser.',true)
  }catch(error){await fail(response,error)}});
  document.getElementById('v2versionsBtn').addEventListener('click',loadVersions);
  document.getElementById('v2refreshBtn').addEventListener('click',loadQa);
  loadQa();
})();</script>`;
}

router.use((req, res, next) => {
  const match = req.method === "GET"
    ? req.path.match(/^\/tenants\/([^/]+)\/site-generator\/([^/]+)\/preview$/)
    : null;
  if (!match) return next();
  const tenantId = match[1]!;
  const siteId = match[2]!;
  if (!canAccess(req, tenantId)) return next();

  const forwardedHost = String(req.headers["x-forwarded-host"] ?? "").split(",")[0]?.trim();
  const apiOrigin = `${req.protocol}://${forwardedHost || req.get("host") || ""}`;

  const originalSend = res.send.bind(res);
  let injected = false;
  (res as any).send = (body: any) => {
    if (injected || typeof body !== "string" || !/<html|<body|<!doctype/i.test(body)) return originalSend(body);
    injected = true;
    const toolbar = toolbarHtml(tenantId, siteId, apiOrigin);
    const nextBody = /<\/body>/i.test(body) ? body.replace(/<\/body>/i, `${toolbar}</body>`) : `${body}${toolbar}`;
    return originalSend(nextBody);
  };
  next();
});

export default router;
