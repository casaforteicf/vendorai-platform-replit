import {test,expect} from "vitest";
import {conciliarRetiradas} from "./retiradas-servico.js";
test("retirada antecipada entregue é limitada à data, serviço, unidade e saldo restante",()=>{
 const b={id:"r",dataServico:"2026-12-29",servicoDestino:"almoco",insumoId:"a",unidadeBase:"g",quantidadeBase:"70",status:"entregue",baixaAplicadaEm:new Date("2026-12-28")};
 const usar=conciliarRetiradas([b,b,{...b,id:"p",status:"pendente"},{...b,id:"n",baixaAplicadaEm:null}]);
 expect(usar("2026-12-28","almoco","a","g",80)).toBe(0);
 expect(usar("2026-12-29","jantar","a","g",80)).toBe(0);
 expect(usar("2026-12-29","almoco","a","kg",80)).toBe(0);
 expect(usar("2026-12-29","almoco","a","g",40)).toBe(40);
 expect(usar("2026-12-29","almoco","a","g",80)).toBe(30);
});
