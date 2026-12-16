import type { EscalaState, EscalaStaff } from "./escala-ab";

type Grade = {
  period: string; first: number; last: number; sector: string; count: number;
  staff: Array<Pick<EscalaStaff, "name" | "shift" | "regime" | "start" | "end" | "schedule">>;
};
const nome = (v:string) => v.trim().replace(/\s+/g," ").toLocaleUpperCase("pt-BR");

export function integrarGrade(estado: EscalaState, grade: Grade) {
  if (grade.period !== estado.start.slice(0,7)) throw Error("Selecione o mês do PDF antes de importar.");
  const staff = estado.staff.map(p=>({...p,schedule:[...p.schedule]}));
  const vistos = new Set<string>();
  const novos: string[] = [];
  const atualizados: string[] = [];
  for (const item of grade.staff) {
    const id = nome(item.name);
    const encontrados = staff.filter(p=>nome(p.name)===id);
    if (!id || vistos.has(id) || encontrados.length>1) throw Error("Confira o nome repetido antes de importar: "+item.name);
    vistos.add(id);
    if (item.schedule.length!==grade.last-grade.first+1 || item.schedule.some(v=>v!=="T" && v!=="F")) throw Error("Datas incompletas no PDF.");
    let pessoa = encontrados[0];
    if (pessoa) {
      if (nome(pessoa.sector)!==nome(grade.sector)) throw Error(item.name+" está em outro setor. Confira o cadastro antes de importar.");
      atualizados.push(item.name);
    } else {
      pessoa={...item,role:"",sector:grade.sector,breakStart:"",breakEnd:"",sunday:1,schedule:Array(35).fill("—")};
      staff.push(pessoa);
      novos.push(item.name);
    }
    pessoa.start=item.start;
    pessoa.end=item.end;
    pessoa.shift=item.shift;
    pessoa.regime=item.regime;
    pessoa.schedule.splice(grade.first-1,item.schedule.length,...item.schedule);
  }
  if (staff.length>500) throw Error("Máximo de 500 colaboradores.");
  return {estado:{...estado,staff},novos,atualizados};
}
