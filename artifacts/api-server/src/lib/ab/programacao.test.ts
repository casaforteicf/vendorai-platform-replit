import {expect,test} from "vitest";
import {calcularPreparo,programacao,gravacao,chaveItem} from "./programacao.js";
test("frequência, vigência, PAX ausente, zero e rendimento",()=>{
 const p=programacao.parse({revisao:0,grupos:[],preparos:[{item:"Polenta",referencia:10,base:50,dias:[1,6],responsavel:"",horario:"06:30",unidade:"fatia",validade:24,inicio:"2026-12-01",fim:null,cobertura:50,rendimento:80}]}).preparos[0]!;
 expect(calcularPreparo(p,"2026-12-28",100)).toBe(12.5);
 expect(calcularPreparo(p,"2026-12-26",0)).toBe(0);
 expect(calcularPreparo(p,"2026-12-26",null)).toBeNull();
 expect(calcularPreparo(p,"2026-12-27",100)).toBeUndefined();
 expect(calcularPreparo(p,"2026-11-30",100)).toBeUndefined();
});
test("não permite PAX do arquivo nem mistura chaves de dias distintos",()=>{
 expect(gravacao.safeParse({plano:{revisao:0,grupos:[],preparos:[]},origem:"PDF",itens:[],pax:99}).success).toBe(false);
 expect(chaveItem("Pães","Pão",1)).toBe(chaveItem("paes","pao",1));
 expect(chaveItem("Pães","Pão",1)).not.toBe(chaveItem("paes","pao",2));
});
