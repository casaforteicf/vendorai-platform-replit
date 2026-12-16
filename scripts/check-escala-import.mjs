import assert from "node:assert/strict";
import fs from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import vm from "node:vm";
const read = file => fs.readFileSync(file,"utf8");
const lib="artifacts/frontend/src/lib/escala-";
const scope={};
for (const file of [lib+"ab.ts",lib+"print.ts",lib+"import-pdf.ts","artifacts/api-server/src/lib/escala-pdf.ts"]) {
  const code=stripTypeScriptTypes(read(file).replace(/^import .*$/gm,"").replace(/^export /gm,""));
  vm.runInNewContext(code,scope);
}
const {lerGrade,integrarGrade,normalizarEstado,estadoInicial,htmlCompleta}=scope;
const item=(str,x,y)=>({str,transform:[1,0,0,1,x,y]});
const simple=[item("A&B / QUIOSQUE",0,600),item("Escala de 16 a 31 de dezembro de 2026",0,530),
 ...Array.from({length:16},(_,i)=>item(String(i+16),350+i*29,450)),
 item("A <B> M 5x2 integral 08:00–17:24",10,400),item("F",352,400),
 item("F = folga Célula em branco = dia de trabalho 1 folgas no período",0,20)];
assert.throws(()=>lerGrade(simple.filter(c=>c.str!=="F")));
const grade=lerGrade(process.argv[2]?JSON.parse(read(process.argv[2])):simple);
if(process.argv[2]){assert.equal(grade.staff.length,7);assert.equal(grade.count,35);}
const old=estadoInicial("2026-12-01");
const prior={...grade.staff[0],sector:"Quiosque",role:"Atendimento",breakStart:"12:00",breakEnd:"12:30",schedule:Array(35).fill("T"),sunday:1};
old.staff=[prior,{...prior,sector:"Salão",name:"OUTRO"}];
const merged=integrarGrade(old,grade);
assert.equal(merged.estado.staff.length,grade.staff.length+1);
assert.equal(merged.estado.staff[0].role,"Atendimento");
assert.equal(merged.estado.staff[0].breakEnd,"12:30");
assert.equal(merged.estado.staff[1].name,"OUTRO");
assert.equal(merged.estado.staff[0].schedule[14],"T");
assert.equal(merged.estado.staff[0].schedule[15],"F");
assert.equal(prior.schedule[15],"T");
assert.throws(()=>integrarGrade({...old,start:"2026-11-01"},grade));
assert.throws(()=>integrarGrade({...old,staff:[prior,prior]},grade));
const normalized=normalizarEstado(JSON.parse(JSON.stringify(merged.estado)),old.start);
if(process.argv[2])assert.equal(normalized.staff[2].schedule[14],"—");
assert.equal(integrarGrade(normalized,grade).novos.length,0);
const html=htmlCompleta(normalized,11,true);
for(const text of ["RASCUNHO LOCAL","12:30","Retorno","Horas no mês","OUTRO","Quiosque","Salão","31<small"])assert.ok(html.includes(text),text);
if(!process.argv[2]) assert.ok(html.includes("A &lt;B&gt;"));
const api=read("artifacts/api-server/src/routes/hotel_escalas.ts");
assert.match(api,/pendencias.length > 0 && !parsed.data.salvarRascunho/);
assert.match(api,/if \(parsed.data.acao !== "reabrir"\)[\s\S]*?pendencias.length > 0/);
assert.match(api,/versaoBase !== \(existente\?\.version \?\? 0\)/);
console.log("OK: período",grade.period,"pessoas",grade.staff.length,"folgas",grade.count,"mesclagem, repetição e impressão");

const tela = read("artifacts/frontend/src/pages/hotelaria/HotelEscalas.tsx");
const save = stripTypeScriptTypes(tela.slice(tela.indexOf("async function salvar()"),tela.indexOf("async function carregarHistorico")));
const ctx={tenantId:"exemplo",token:"fake",baseSalva:"ok",salvando:false,conflito:false,versao:11,
 estado:normalized,base:"/mock",headers:{},normalizarEstado,window:{confirm:()=>true}};
for (const key of ["Erro","Mensagem","Estado","Historico","Versao","BaseSalva","Conflito","Salvando"]) ctx["set"+key]=v=>ctx[key[0].toLowerCase()+key.slice(1)]=v;
vm.runInNewContext(save,ctx);
ctx.fetch=async (_,opts)=>{
 const data=JSON.parse(opts.body);
 assert.equal(data.versaoBase,11);
 assert.equal(data.salvarRascunho,true);
 return {ok:true,json:async()=>({config:{version:12,state:data.state},pendencias:["revisar"]})};
};
await ctx.salvar();
assert.equal(ctx.versao,12);
assert.match(ctx.mensagem,/Validação/);
ctx.fetch=async()=>({ok:false,status:409,json:async()=>({error:"conflito"})});
await ctx.salvar();
assert.equal(ctx.conflito,true);
assert.equal(ctx.versao,12);
assert.equal(ctx.salvando,false);
console.log("OK: salvar como rascunho e tratar resposta de conflito simulada");

const onlyNew=integrarGrade(estadoInicial("2026-12-01"),grade).estado;
const previous=JSON.stringify(onlyNew.staff.map(p=>p.schedule));
scope.gerarEscala(onlyNew);
assert.equal(JSON.stringify(onlyNew.staff.map(p=>p.schedule)),previous);
assert.ok(onlyNew.staff.every(p=>p.schedule.slice(0,15).every(v=>v==="—")));
assert.ok(scope.contar(onlyNew).slice(0,15).every(d=>d.total===0));
assert.equal(onlyNew.staff.flatMap(p=>p.schedule).filter(v=>v==="F").length,grade.count);
assert.ok(htmlCompleta(onlyNew,null,true).includes("não aplicável"));
console.log("OK: dias 1–15 excluídos inclusive após gerar a escala");
