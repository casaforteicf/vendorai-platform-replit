import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
const src = readFileSync("artifacts/frontend/src/AppLegacy.tsx","utf8");
const code = src.slice(src.indexOf("function RedirectPage"),src.indexOf("function MarketingSettingsOnlyPage")).replace(": { to: string }","");
const aliases = [...src.matchAll(/<Route path="([^"]+)">.*?<RedirectPage to="([^"]+)"/g)];
assert.ok(aliases.length >= 12);
function check(call, search, expected) {
  const history = ["/leads","alias"];
  runInNewContext(code + "\n" + call, {
    URLSearchParams, window: {location:{search}}, useEffect: fn => fn(),
    useLocation: () => ["/alias",(to,opts) => opts?.replace ? history.splice(-1,1,to) : history.push(to)]
  });
  assert.equal(history.pop(),expected);
  assert.deepEqual(history,["/leads"]);
}
for(const [,from,to] of aliases) {
  assert.ok(!aliases.some(([,path])=>path===to),from);
  check("RedirectPage({to:"+JSON.stringify(to)+"})","",to);
}
check("LegacyCampaignHubRedirect()","","/content?tab=campanhas");
check("LegacyCampaignHubRedirect()","?view=mercados","/content?tab=campanhas&view=mercados");
console.log(aliases.length+2,"casos aprovados");
