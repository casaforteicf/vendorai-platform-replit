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
  for (const [cardapioId,gramas] of [["0",6000],["1",12750]] as const) {
    const selecao = calcularNecessidade(dados as unknown as DadosNecessidade, {ocorrencias:[{data,servico,cardapioId}]});
    expect(selecao.dias).toHaveLength(1);
    expect(selecao.dias[0]?.cardapioId).toBe(cardapioId);
    expect(selecao.necessidades[0]?.necessario).toBe(gramas);
  }
  const ausente=calcularNecessidade(dados as unknown as DadosNecessidade,{ocorrencias:[{data,servico,cardapioId:"ausente"}]});
  expect(ausente.necessidades).toHaveLength(0);
});

it("usa a previsão atual da agenda importada e abate apenas a baixa vinculada uma vez",()=>{
  const data="2099-01-01",servico="almoco";
  const baixa={id:"r",dataServico:data,servicoDestino:servico,insumoId:"i",unidadeBase:"g",
    quantidadeBase:"4000",status:"entregue",baixaAplicadaEm:new Date("2098-12-31")};
  const dados={menus:[{id:"m",data,servico,agendaDia:{base:999,origemImportacao:true}}],
    previsoes:[{data,servico,ocupacao:150,adultosEquivalentes:"125"}],
    itens:[{cardapioId:"m",fichaId:"f",porcoesPorPax:"1"}],fichas:[{id:"f"}],
    insumos:[{fichaId:"f",insumoId:"i",insumoNome:"Maminha",unidadeBase:"g",quantidadePorPorcao:"96",fatorCorrecao:"1"}],
    saldos:[{insumoId:"i",quantidade:"5"}],matrizes:[],comprados:[],catalogo:[{id:"i",unidade:"kg"}],
    baixas:[baixa,baixa,{...baixa,id:"j",servicoDestino:"jantar"}]} as unknown as DadosNecessidade;
  expect(calcularNecessidade(dados).necessidades[0]).toMatchObject({necessario:12,retirado:4,pendente:8,disponivel:5,comprar:3});
  dados.previsoes[0]!.adultosEquivalentes="25";
  expect(calcularNecessidade(dados).necessidades[0]).toMatchObject({necessario:2.4,retirado:2.4,pendente:0,comprar:0});
  dados.previsoes=[];
  expect(calcularNecessidade(dados).necessidades).toHaveLength(0);
});
