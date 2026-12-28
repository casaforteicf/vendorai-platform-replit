import {expect,it} from "vitest";
import {calcularNecessidade,type DadosNecessidade} from "./necessidade-planejamento";
it("dois eventos no mesmo dia usam públicos próprios sem multiplicar a previsão geral",()=>{
  const data="2026-12-27",servico="evento";
  const dados={menus:[40,85].map((base,i)=>({id:String(i),data,servico,nome:"Recepção "+i,agendaDia:{base}})),
    previsoes:[{data,servico,ocupacao:700}],itens:["0","1"].map(cardapioId=>({cardapioId,fichaId:"f",porcoesPorPax:"1"})),
    fichas:[{id:"f"}],insumos:[{fichaId:"f",insumoId:"i",insumoNome:"Frango",unidadeBase:"g",quantidadePorPorcao:"150",fatorCorrecao:"1"}],
    saldos:[],matrizes:[],comprados:[],catalogo:[]};
  const r=calcularNecessidade(dados as unknown as DadosNecessidade);
  expect(r.dias.map(d=>d.adultosEquivalentes)).toEqual([40,85]);
  expect(r.necessidades[0]!.necessario).toBe(18750);
});
