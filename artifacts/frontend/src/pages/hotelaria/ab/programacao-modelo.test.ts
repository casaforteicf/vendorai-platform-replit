import {test,expect} from "vitest";
import {lerTabela,referenciaAJ} from "./programacao-modelo";
test("cadastros editáveis completos sem presumir base",()=>{
 const cafe=referenciaAJ("cafe_manha",1);
 expect(cafe.preparos).toHaveLength(16);
 expect(cafe.grupos).toHaveLength(9);
 expect(cafe.preparos.every(p=>p.base===null)).toBe(true);
 expect(referenciaAJ("almoco",1).itens).toHaveLength(15);
});
test("porção decimal, duplicidade e pré-produção",()=>{
 const lote=lerTabela("almoco;Sobremesas;;Torta de café da Dona Soeli;10;g;925;;\nalmoco;Sobremesas;;Torta de café Dona Soeli;10;g;925;;\nalmoco;Pré-produção;;Bolinho;;unidade;58,80;diário;Ana\ncafe_manha;Frutas;;Mamão;0,03;kg;2,775;;","almoco",2);
 expect(lote.itens).toHaveLength(2);
 expect(lote.avisos.join(" ")).toMatch(/duplicata/);
 expect(lote.preparos[0]?.referencia).toBe(58.8);
 expect(lote.preparos[0]?.dias).toHaveLength(7);
});
