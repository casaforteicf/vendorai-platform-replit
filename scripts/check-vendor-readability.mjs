import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const read = path => readFileSync("artifacts/frontend/src/" + path, "utf8");
const css = read("responsive-type-scale.css");
const sidebar = read("components/layout/SidebarLayoutLegacy.tsx");
const selectors = css.split("font-size: var(--vendor-type-caption);")[0].split("}").at(-1);
for (let n = 6; n <= 10; n++) assert.ok(selectors.includes(".text-\\[" + n + "px\\]"));
let cases = 0;
for (const [name,min,base,vw,max] of [
  ["caption",13,12.6,.1,13.6],["label",13,12.7,.1,14],
  ["compact",13.5,13.2,.12,14.5],["body",15.5,15.1,.14,16.5]
]) {
  const rule = css.split("--vendor-type-"+name+": ")[1].split(";")[0];
  const [,lo,mid,slope,hi] = rule.match(/^clamp\(([\d.]+)rem, ([\d.]+)rem \+ ([\d.]+)vw, ([\d.]+)rem\)$/).map(Number);
  for (const width of [320,360,390,768,1024,1366,1440,1920]) {
    const size = root => Math.max(lo*root,Math.min(mid*root+slope*width/100,hi*root));
    assert.ok(Math.abs(size(16)-Math.max(min,Math.min(base+vw*width/100,max)))<1e-6);
    assert.ok(size(20)>size(16));
    cases++;
  }
}
assert.match(sidebar,/aria-label="Abrir menu principal"/);
assert.match(sidebar,/<SheetTitle className="sr-only">Menu principal/);
assert.match(read("components/ui/sheet.tsx"),/>Fechar<\/span>/);
for (const group of ["relatorios","conteudo"]) assert.ok(sidebar.includes("aria-expanded={"+group+"Open}"));
const start = sidebar.indexOf("useEffect(",sidebar.indexOf("const [mobileOpen,"));
const hooks = sidebar.slice(start,sidebar.indexOf("}, [mobileOpen]);",start)+"}, [mobileOpen]);".length);
let closes=0, listener, cleanup;
const media={matches:false,addEventListener:(type,fn)=>listener=fn,removeEventListener:(type,fn)=>assert.equal(fn,listener)};
runInNewContext(hooks,{mobileOpen:true,location:"/leads",window:{matchMedia:()=>media},
  useEffect:fn=>cleanup=fn(),setMobileOpen:v=>{assert.equal(v,false);closes++}});
assert.equal(closes,1);
listener();
assert.equal(closes,1);
media.matches=true;
listener();
assert.equal(closes,2);
cleanup();
console.log(cases,"combinações de escala e largura, marcação e efeitos do menu aprovados");
