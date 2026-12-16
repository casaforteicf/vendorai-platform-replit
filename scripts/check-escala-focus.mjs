import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {runInNewContext} from "node:vm";

const src = readFileSync("artifacts/frontend/src/pages/hotelaria/HotelEscalas.tsx","utf8");
const key = src.match(/estado\.staff\.map\(\(s, i\) => <tr key=\{(.+?)\} className/)[1];
const identity = (s,i) => runInNewContext(key,{s,i});
const staff = Array.from({length:4},()=>({name:"NOVO COLABORADOR",role:"Auxiliar",schedule:["T","F"]}));
const before = staff.map(identity);
assert.equal(new Set(before).size,4);
staff[0].name = "T";
assert.deepEqual(staff.map(identity),before,"A primeira letra não pode recriar a linha");
const update = stripTypeScriptTypes(src.slice(src.indexOf("function atualizar("),src.indexOf("function gerar()")));
let state = {staff};
for(const [field,word] of [["name","Tânia da Silva"],["role","Auxiliar de salão"]]){
  const handler = src.split("value={s."+field+"} onChange={")[1].split("} />")[0];
  for(const value of ["",...Array.from(word,(_,i)=>word.slice(0,i+1)),word.slice(0,-1),word]){
    const event = {currentTarget:{value}};
    let queued;
    runInNewContext(update+"\n("+stripTypeScriptTypes(handler)+")(event)",{event,i:0,setEstado:fn=>queued=fn});
    event.currentTarget=null;
    state=queued(state);
    assert.equal(state.staff[0][field],value);
    assert.deepEqual(Array.from(state.staff,identity),before);
  }
}
assert.equal(state.staff[1].name,"NOVO COLABORADOR");
assert.equal(state.staff[0].schedule.join(""),"TF");
console.log("OK: chave de linha, nome, cargo, acentos, espaços, apagar e redigitar, linhas duplicadas e escala");
