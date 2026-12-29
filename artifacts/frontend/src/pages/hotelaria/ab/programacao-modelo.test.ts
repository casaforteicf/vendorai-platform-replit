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
test("briefing diurno com linhas quebradas, data divergente e unidades mistas",()=>{
 const texto=["BRIFFING DIURNO - TERÇA","DATA 11/9/2026","ITEM % PAX QUANTIDADE MEDIDA","ESTUFA:","1- Pão de","queijo 0,6 56 UNIDADE","SOBREMESAS GRAMAS P/ HOSPEDE QUANTIDADE MEDIDA","PUDIM 30,00 2775 KG","BRIGADEIRO 1,00 93 UNIDADES","PRÉ PRODUÇÃO DO DIA","4. Sanduichão 15,60 FATIAS DIÁRIO"].join("\n");
 const cafe=lerTabela(texto,"cafe_manha",1);
 expect(cafe.itens[0]?.fator).toBe(0.6);
 expect(cafe.preparos[0]?.referencia).toBe(15.6);
 expect(cafe.avisos.join(" ")).toContain("divergentes");
 const almoco=lerTabela(texto,"almoco",1);
 expect(almoco.itens.map(i=>i.unidade)).toEqual(["g","unidade"]);
 expect(almoco.avisos.join(" ")).toContain("2775 KG");
});
test("Excel real com decimal e dois dias preserva consumo por PAX",async()=>{
 const x=await import("xlsx");
 const {lerPlanilha}=await import("./programacao-modelo");
 const livro=x.utils.book_new();
 x.utils.book_append_sheet(livro,x.utils.aoa_to_sheet([
  ["servico","segmento","grupo","item","por_pessoa","unidade","quantidade","dias","responsavel"],
  ["cafe_manha","Frios","Frios","Queijo",0.01,"kg",0.925,"segunda, sábado",""]
 ]),"Café");
 const buffer=x.write(livro,{bookType:"xlsx",type:"array"});
 const {itens}=lerTabela(await lerPlanilha(buffer),"cafe_manha",2);
 expect(itens).toHaveLength(1);
 expect(itens[0]?.fator).toBe(0.01);
 expect(itens[0]?.dias).toEqual([1,6]);
});
