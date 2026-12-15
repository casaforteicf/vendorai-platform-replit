import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const read = file => readFileSync("artifacts/frontend/src/"+file+".tsx","utf8");
const src = read("AppLegacy");
let count = 0;
function check(name, state, expected) {
  const part = src.split("function "+name+"Route(")[1].split("\n}")[0];
  const start = part.indexOf("const rawIsSA");
  const init = start < 0 ? "" : part.slice(start,part.indexOf("useEffect("));
  const effect = part.slice(part.indexOf("useEffect(")).split("]);")[0]+"]);";
  const redirects = [];
  runInNewContext(init+effect,{
    isLoading:false,token:"fake",user:{platformRole:"member"},tenantOverride:null,...state,
    useEffect:fn=>fn(),setLocation:(to,opts)=>redirects.push([to,opts?.replace])
  });
  assert.deepEqual(redirects,expected ? [[expected,true]] : [],name);
  count++;
}
for (const name of ["Protected","FullscreenProtected","Partner","SuperAdmin","Varejo","Supermercado","Construcao"]) {
  check(name,{token:null,user:null},"/login");
  check(name,{isLoading:true,token:null,user:null});
}
for (const [name,role] of [["Partner","partner"],["SuperAdmin","super_admin"]]) {
  check(name,{},"/");
  check(name,{user:{platformRole:role}});
}
for (const [name,vertical] of [["Varejo","Varejo de Roupas & Acessórios"],["Supermercado","Supermercado"],["Construcao","Construção Civil"]]) {
  check(name,{},"/");
  check(name,{user:{tenantVertical:vertical}});
  check(name,{user:{platformRole:"super_admin"}},"/admin/verticais");
  check(name,{user:{platformRole:"super_admin"},tenantOverride:{vertical}});
}
check("Public",{},"/tad");
check("Public",{user:{platformRole:"partner"}},"/partner");
check("Public",{token:null,user:null});
check("Register",{},"/");
check("Register",{user:{platformRole:"super_admin"}});
check("Onboarding",{},"/configuracoes?tab=plano-negocios");
check("Onboarding",{token:null},"/login");
assert.doesNotMatch(src,/DIAG spinner|<Spinner/);
for(const file of ["App","AppLegacy"]) assert.match(read(file),/<AppShellFallback/);
const shell = read("AppShellFallback");
let timer, cleanup, slow=false, next;
runInNewContext(shell.slice(shell.indexOf("const [slow"),shell.indexOf("return (\n    <div"))+"reloadLatest();",{
  React:{useState:()=>[false,v=>slow=v],useEffect:fn=>cleanup=fn()},
  window:{setTimeout:(fn,ms)=>{assert.equal(ms,8000);timer=fn;return 1},clearTimeout:id=>assert.equal(id,1),
    location:{href:"https://example.org/app/leads?q=abc#tab",replace:v=>next=new URL(v)}},URL
});
assert.equal(slow,false);
timer();
assert.equal(slow,true);
cleanup();
assert.equal(next.pathname,"/app/leads");
assert.equal(next.searchParams.get("q"),"abc");
assert.equal(next.hash,"#tab");
console.log(count,"cenários de navegação e espera de 8 segundos aprovados");
