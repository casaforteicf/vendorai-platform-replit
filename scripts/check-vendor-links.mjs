import { readFileSync, existsSync } from "node:fs";
import assert from "node:assert/strict";

const root = "artifacts/frontend/src/";
const read = file => readFileSync(root + file, "utf8");
const app = read("AppLegacy.tsx");
const routes = [...app.matchAll(/<Route path="([^"]+)"/g)].map(m => m[1]);
const sources = new Set(["components/layout/SidebarLayout.tsx","components/layout/SidebarLayoutLegacy.tsx","components/layout/SuperAdminSidebarLayout.tsx"]);
for (const [,name] of app.matchAll(/const \w+\s*=\s*lazy\(.*?import\("@\/(.*?)"/g)) {
  sources.add(existsSync(root + name + ".tsx") ? name + ".tsx" : name + "/index.tsx");
}
assert.ok(routes.length && sources.size > 3);
const errors = [];
let count = 0;
const match = (route,path) => {
  const parts = route.replace(/\/$/,"").split("/");
  const values = path.replace(/\/$/,"").split("/");
  return parts.length === values.length && parts.every((part,i) => part.startsWith(":") ? !!values[i] : part === values[i]);
};
for (const file of sources) {
  const source = read(file);
  for (const entry of source.matchAll(/(?:href\s*[:=]\s*\{?|(?:navigate|setLocation|setPath|push|goTo)\(|location.href\s*=\s*)\s*["'`](\/[^"'`?#\s]*)/g)) {
    const path = entry[1].replace(/\$\{[^}]+\}/g,"id");
    if (/^\/(?:api|assets|uploads|\/)/.test(path)) continue;
    count++;
    if (!routes.some(route => match(route,path))) errors.push(file + ":" + source.slice(0,entry.index).split("\n").length + " " + path);
  }
}
console.log(sources.size,"arquivos,",count,"referências,",errors.length,"sem destino");
assert.deepEqual(errors,[]);
const video = read("pages/video/VideoHome.tsx");
assert.ok(video.includes('navigate("/content?tab=campanhas&view=organicas")'));
assert.ok(video.includes('navigate("/content-studio/video/produto")'));
