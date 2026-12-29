import {expect,test} from "vitest";
import {podeAtualizarSerie} from "./serie-matriz.js";
const base={matrizSerieId:"A",ativo:true,status:"rascunho"};
test("preserva histórico, exceções, publicações e conflitos entre menus",()=>{
 const aplicar=(v:(typeof base | {matrizSerieId:null;ativo:boolean;status:string})[],dia="2027-01-02")=>podeAtualizarSerie(v,"A",dia,"2027-01-01");
 expect(aplicar([base])).toBe(true);
 expect(aplicar([base],"2026-12-31")).toBe(false);
 expect(aplicar([base,base])).toBe(false);
 expect(aplicar([{...base,matrizSerieId:null}])).toBe(false);
 expect(aplicar([{...base,status:"publicado"}])).toBe(false);
 expect(aplicar([{...base,matrizSerieId:"B"}])).toBe(false);
});
