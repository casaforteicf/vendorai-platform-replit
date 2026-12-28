import {expect,test} from "vitest";
import {entradaDemandaDoServico as base} from "./quantitativo-cardapio.js";
import {consolidarConfiguracao,validarParametro} from "./parametros.js";
const dia="2026-12-28";
const chave="demanda.marmitas_jantar";
const config=(valor:number|string)=>consolidarConfiguracao([
  {chave,valor:15,servico:null},{chave:chave+"."+dia,valor,servico:null},
  {chave:"demanda.funcionarios_refeicao",valor:42,servico:null}
]);
test("contagens distintas e independentes da ocupação",()=>{
 expect(base(undefined,"refeitorio",config(0),dia)?.funcionarios).toBe(42);
 expect(base(undefined,"refeitorio_noite",config(0),dia)?.funcionarios).toBe(0);
 expect(base(undefined,"refeitorio_noite",config("padrao"),dia)?.funcionarios).toBe(15);
 expect(base(undefined,"almoco",config(0),dia)).toBeNull();
 expect(base({funcionarios:4,funcionariosNoite:8},"refeitorio_noite")?.funcionarios).toBe(8);
 expect(base({adultos:17},"almoco",config(5),dia)?.funcionarios).toBe(0);
});
test("rejeita quantidade fracionária e data inexistente",()=>{
 expect(()=>validarParametro(chave,2.5)).toThrow();
 expect(()=>validarParametro(chave+".2026-02-30",0)).toThrow();
});
