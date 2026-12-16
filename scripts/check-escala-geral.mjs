import assert from "node:assert/strict";
import fs from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import vm from "node:vm";
const ctx={};
for(const file of ["ab","print","xlsx"]){
  const raw=fs.readFileSync("artifacts/frontend/src/lib/escala-"+file+".ts","utf8");
  const local={...ctx};
  vm.runInNewContext(stripTypeScriptTypes(raw.replace(/^import .*$/gm,"").replace(/^export /gm,"")),local);
  Object.assign(ctx,local);
}
const rows=process.argv[2]?JSON.parse(fs.readFileSync(process.argv[2],"utf8")):[
 ["16 a 31 de dezembro de 2026"],["Setor","Colaborador","Turno","Entrada","Saída","16/12\nQua","17/12\nQui"],
 ["Salão","Ana (salão)","M",.25,.625,"06:00\n15:00","FT"],["Cozinha","Bia","Extra",null,null,"—","T"]];
const start="2026-12-01";
const run=(grid,estado)=>ctx.lerEscalaUnica({SheetNames:["Escala geral"],Sheets:{"Escala geral":{}}},{utils:{sheet_to_json:()=>grid}},start,estado);
const base=ctx.estadoInicial(start);
const out=run(rows,base);
assert.equal(base.staff.length,0);
assert.equal(out.resumo.geral.faltas,1);
const {staff}=ctx.normalizarEstado(out.estado,start);
assert.equal(staff.length,process.argv[2]?28:2);
assert.equal(staff[0].start,"06:00");
assert.equal(staff[0].schedule[15],"T");
assert.ok(staff.every(p=>p.schedule.slice(0,15).every(v=>v==="—")));
assert.ok(ctx.htmlCompleta(out.estado,12,true).includes(">FT</td>"));
if(process.argv[2]){
 assert.equal(out.resumo.setores["Salão"],15);
 assert.equal(out.resumo.setores.Cozinha,13);
 assert.equal(out.resumo.geral.pendentes,10);
 const days=staff.flatMap(p=>p.schedule.slice(15,31));
 for(const [code,n] of Object.entries({F:116,FT:1,T:309,"—":22}))assert.equal(days.filter(v=>v===code).length,n);
}
const current={...base,staff:[{...staff[0],name:staff[0].name.split(" (")[0],schedule:Array(35).fill("F"),breakStart:"11:00"},...Array.from({length:32},(_,i)=>({...staff[0],name:"Outra pessoa "+i,sector:"Quiosque"}))]};
const merged=run(rows,current);
assert.equal(merged.estado.staff.length,32+staff.length);
assert.equal(merged.estado.staff[0].breakStart,"11:00");
assert.equal(merged.estado.staff[0].schedule[14],"F");
assert.equal(merged.estado.staff[1].sector,"Quiosque");
assert.equal(run(rows,merged.estado).resumo.geral.novos.length,0);
assert.throws(()=>run([...rows,rows.at(-1)],base));
console.log("OK: grade, datas, falta, horários, mesclagem, reimportação e impressão",out.resumo.setores);
