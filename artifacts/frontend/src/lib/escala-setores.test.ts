import {it,expect} from "vitest";
import {estadoInicial,configurarGrupo,catalogoEscala,normalizarEstado,trocarPeriodo,gerarMetas,contar,grupoIndice} from "./escala-ab";

const bar={setor:"Bar da Piscina",turno:"Tarde",inicio:"13:00",fim:"19:00",manha:false};
it("mantém a meta e o setor ao recarregar e iniciar outro mês",()=>{
  const s=estadoInicial("2027-01-01");
  configurarGrupo(s,8,bar);
  s.minimums![8]=3;
  gerarMetas(s);
  const salvo=normalizarEstado(JSON.parse(JSON.stringify(s)),s.start);
  expect(contar(salvo)[0]!.extras[8]).toBe(3);
  const outro=trocarPeriodo(salvo,"2027-02-01");
  expect(catalogoEscala(outro).lista[8]).toEqual(bar);
  expect(outro.days[0]!.targets).toHaveLength(9);
  expect(outro.minimums![8]).toBe(3);
});
it("renomeia o setor em todos os turnos sem trocar os índices da equipe",()=>{
  const s=estadoInicial("2027-01-01");
  s.staff=["M","N"].map(shift=>({name:"Teste "+shift,role:"Auxiliar",sector:"Cozinha",shift,regime:"5x2 integral",start:"07:30",breakStart:"11:30",breakEnd:"12:30",end:"16:54",sunday:1,schedule:s.days.map(()=>"T" as const)}));
  configurarGrupo(s,0,{...bar,turno:"Dia"});
  expect(s.staff.map(p=>p.sector)).toEqual([bar.setor,bar.setor]);
  expect(s.staff.map(p=>p.shift)).toEqual(["Dia","N"]);
  expect(s.staff.map(p=>grupoIndice(p,s))).toEqual([0,1]);
  const antes=JSON.stringify(s);
  let recusado=false;
  try{configurarGrupo(s,8,{...bar,turno:"dia"});}catch{recusado=true;}
  expect(recusado).toBe(true);
  expect(JSON.stringify(s)).toBe(antes);
});
