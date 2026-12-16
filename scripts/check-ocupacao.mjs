import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";

const src = readFileSync("artifacts/frontend/src/pages/hotelaria/ab/Ocupacao.tsx","utf8");
const part = (a,b) => src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
const state = {auth:{},token:"teste",tenantId:"hotel",inicio:"2026-12-16",fim:"2026-12-22",
  escopo:"hotel:2026-12-16",escopoDiario:"hotel:2026-12-16",escopoPrevisao:"hotel:2026-12-16",
  salvando:null,salvandoDiario:false,carregando:false,ids:{"d|b":"antigo"},equivalencias:{},
  pendentes:{current:new Set(["d","diarias"])},SERVICOS_DIA:[{chave:"a"},{chave:"b"}],
  chave:(d,s)=>d+"|"+s,formatarDataBR:String,mensagemDoErro:String,
  diarias:[{data:"d",criancas06:"2",criancas712:"3"}],CAMPOS_OCUPACAO_DIARIA:["criancas06","criancas712"],
  versaoDiaria:0,versaoPrevisao:0};
for(const name of ["Erro","Aviso","Ids","Salvando","ErroDiario","AvisoDiario","SalvandoDiario","VersaoDiaria","VersaoPrevisao","Carregando","EscopoPrevisao","Linhas","Equivalencias"]){
  const key=name[0].toLowerCase()+name.slice(1);
  state["set"+name]=v=>state[key]=typeof v==="function"?v(state[key]):v;
}
let writes=0,fail=true;
state.salvarPrevisaoBriffing=async()=>{writes++;return {id:"novo"}};
state.excluirPrevisaoBriffing=async()=>{if(fail)throw Error("rede")};
state.salvarOcupacaoDiaria=async(_,rows)=>{assert.equal(rows[0].criancas,5);return {}};
const funcs=part("async function salvarDiarias","  useEffect(")+part("async function salvarPrevisoes","  return (\n    <main");
runInNewContext(stripTypeScriptTypes(funcs),state);
await state.salvarDiarias();
assert.equal(state.versaoDiaria,1);
assert.equal(state.versaoPrevisao,0);
assert.deepEqual([...state.pendentes.current],["d"]);
const row={data:"d",a:"0",b:""};
await state.salvarPrevisoes([row,{...row,a:"-1"}],"todos");
assert.equal(writes,0);
assert.match(state.erro,/inválida/);
await state.salvarPrevisoes([row],"d");
assert.match(state.erro,/parcial/);
assert.equal(state.ids["d|a"],"novo");
assert.equal(state.ids["d|b"],"antigo");
assert.equal(state.salvando,null);
assert.ok(state.pendentes.current.has("d"));
fail=false;
await state.salvarPrevisoes([row],"d");
assert.equal(state.ids["d|b"],undefined);
assert.equal(state.erro,null);
assert.equal(state.pendentes.current.size,0);
state.atualizaImportacao();
assert.equal(state.versaoDiaria,2);
assert.equal(state.versaoPrevisao,1);
let finish,cleanup;
state.listarPrevisoesBriffing=()=>new Promise(resolve=>finish=resolve);
state.useEffect=fn=>cleanup=fn();
state.gerarLinhas=()=>[];
const effect=src.slice(src.lastIndexOf("useEffect(",src.indexOf("void listarPrevisoesBriffing")),src.indexOf("function aplicarSugestoes"));
runInNewContext(stripTypeScriptTypes(effect),state);
cleanup();
state.linhas=["outra semana"];
finish([]);
await new Promise(resolve=>setImmediate(resolve));
assert.equal(state.linhas[0],"outra semana");
assert.equal(state.carregando,true);
console.log("OK: idade, rascunho, validação, falha parcial, nova tentativa, atualização e resposta atrasada");
