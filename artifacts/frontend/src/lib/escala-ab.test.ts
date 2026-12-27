import { describe, expect, it } from "vitest";
import { planejarFolgas, balancoExtras, alertasCobertura, avisosEscala, cobertura, contar, diasNoMes, estadoInicial, fmtHoras, gerarEscala, gerarMetas, matrizPadrao, metasDoDia, minutosTrabalho, normalizarEstado, problemasEscala, rotuloDia, tipoTarifa, trocarPeriodo, validar, valorTarifa } from "./escala-ab";

describe("AJEscala — cálculo", () => {
  it("cria 35 dias e datas sequenciais", () => {
    const estado = estadoInicial("2026-12-01");
    expect(estado.days).toHaveLength(35);
    expect(rotuloDia(estado, 0)).toBe("01/12");
    expect(rotuloDia(estado, 34)).toBe("04/01");
  });

  it("calcula horas líquidas descontando intervalo", () => {
    const staff = { name: "A", role: "Auxiliar", sector: "Salão", shift: "M", regime: "5x2 integral", start: "08:00", breakStart: "12:00", breakEnd: "13:00", end: "17:24", sunday: 1, schedule: [] };
    expect(minutosTrabalho(staff)).toBe(504);
    expect(fmtHoras(504)).toBe("8h24");
  });

  it("conta efetivos e extras por grupo", () => {
    const estado = estadoInicial("2026-12-01");
    estado.days[0]!.targets = [2, 0, 0, 0, 0, 0, 0, 0];
    estado.staff.push({ name: "A", role: "Cozinheiro", sector: "Cozinha", shift: "M", regime: "5x2 integral", start: "08:00", breakStart: "12:00", breakEnd: "13:00", end: "17:24", sunday: 1, schedule: estado.days.map(() => "F") });
    estado.staff[0]!.schedule[0] = "T";
    const contagem = contar(estado);
    expect(contagem[0]!.ativos[0]).toBe(1);
    expect(contagem[0]!.extras[0]).toBe(1);
  });

  it("gera metas por Pax e valida 5x2", () => {
    const estado = estadoInicial("2026-12-01");
    estado.days[0]!.pax = 150;
    estado.days[0]!.morning = 100;
    gerarMetas(estado);
    expect(estado.days[0]!.targets.some((v) => v > 0)).toBe(true);
    const normalizado = normalizarEstado({ ...estado, staff: [{ name: "A", schedule: estado.days.map(() => "T") }] }, "2026-12-01");
    expect(validar(normalizado).some((item) => item.alertas !== "OK")).toBe(true);
  });

  it("calcula os dias do mês do período", () => {
    expect(diasNoMes("2026-11-01")).toBe(30);
    expect(diasNoMes("2026-12-01")).toBe(31);
    expect(diasNoMes("2026-02-01")).toBe(28);
    expect(diasNoMes("2028-02-01")).toBe(29);
  });

  it("valida só semanas completas no mês", () => {
    const base = estadoInicial("2026-11-01");
    const schedule = Array.from({ length: 30 }, (_, d) => {
      const dia = new Date(2026, 10, d + 1, 12).getDay();
      return dia === 0 || dia === 6 ? "F" : "T";
    });
    const estado = {
      ...base,
      days: base.days.slice(0, 30),
      staff: [{ name: "A", role: "Auxiliar", sector: "Salão", shift: "M", regime: "5x2 integral", start: "08:00", breakStart: "12:00", breakEnd: "13:00", end: "17:24", sunday: 1, schedule }],
    };
    expect(validar(estado)).toEqual([{ nome: "A", alertas: "OK" }]);
  });

  it("gera 5x2 com domingo de folga e cobertura no fim do mês", () => {
    const base = estadoInicial("2026-12-01");
    base.staff = Array.from({ length: 8 }, (_, i) => ({
      name: `P${i}`,
      role: "Auxiliar",
      sector: ["Cozinha", "Salão", "Confeitaria", "Quiosque"][i % 4]!,
      shift: i % 2 ? "N" : "M",
      regime: "5x2 integral",
      start: "08:00",
      breakStart: "12:00",
      breakEnd: "13:00",
      end: "17:24",
      sunday: 1,
      schedule: Array(35).fill("T"),
    }));
    gerarEscala(base);
    const domingos = Array.from({ length: 31 }, (_, d) => d).filter((d) => new Date(2026, 11, d + 1, 12).getDay() === 0);
    for (const pessoa of base.staff) {
      for (const inicio of [5,12,19]) {
        const folgas = pessoa.schedule.slice(inicio, inicio + 7).filter((v) => v === "F").length;
        expect(folgas).toBeGreaterThanOrEqual(2);
      }
      expect(domingos.some((d) => pessoa.schedule[d] !== "T")).toBe(true);
      expect(pessoa.schedule.slice(26, 31).filter((v) => v === "F").length).toBeGreaterThanOrEqual(1);
    }
    for (let d = 0; d < 31; d += 1) expect(base.staff.some((p) => p.schedule[d] === "T")).toBe(true);
    const mes = { ...base, days: base.days.slice(0, 31), staff: base.staff.map((p) => ({ ...p, schedule: p.schedule.slice(0, 31) })) };
    expect(problemasEscala(mes)).toEqual([]);
  });

  it("acusa semana sem 2 folgas, sem domingo e dia sem cobertura", () => {
    const base = estadoInicial("2026-12-01");
    base.staff = [{ name: "A", role: "Auxiliar", sector: "Salão", shift: "M", regime: "5x2 integral", start: "08:00", breakStart: "", breakEnd: "", end: "17:24", sunday: 1, schedule: Array(35).fill("T") }];
    expect(problemasEscala(base).some((p) => p.includes("semana 2 com 0 folga"))).toBe(true);
    expect(problemasEscala(base).some((p) => p.includes("sem domingo de folga"))).toBe(true);
    const semCobertura = { ...base, staff: base.staff.map((p) => ({ ...p, schedule: Array(35).fill("F") })) };
    expect(problemasEscala(semCobertura).some((p) => p.includes("todos os colaboradores de folga"))).toBe(true);
  });

  it("feriado usa a tarifa de feriado", () => {
    const estado = estadoInicial("2026-12-01");
    estado.rates.holiday = 200;
    estado.holidays["2026-12-25"] = true;
    expect(tipoTarifa(estado, 24)).toBe("holiday");
    expect(valorTarifa(estado, 24)).toBe(200);
  });

  it("matriz e mínimos configuráveis mudam as metas", () => {
    const custom = Array.from({ length: 4 }, () => Array(8).fill(1));
    expect(metasDoDia(100, 100, custom)).toEqual(Array(8).fill(1));
    expect(metasDoDia(100, 100, custom, Array(8).fill(5))).toEqual(Array(8).fill(5));

    const estado = estadoInicial("2026-12-01");
    estado.matrix = Array.from({ length: 4 }, () => Array(8).fill(2));
    estado.minimums = Array(8).fill(3);
    estado.days[0]!.pax = 100;
    estado.days[0]!.morning = 100;
    gerarMetas(estado);
    expect(estado.days[0]!.targets).toEqual(Array(8).fill(3));
  });

  it("normaliza matriz e mínimos personalizados", () => {
    const matrix = Array.from({ length: 4 }, () => Array(8).fill(4));
    const normalizado = normalizarEstado({ start: "2026-12-01", matrix, minimums: Array(8).fill(2) }, "2026-12-01");
    expect(normalizado.matrix?.[0]?.[0]).toBe(4);
    expect(normalizado.minimums?.[0]).toBe(2);
    expect(normalizarEstado({ start: "2026-12-01", matrix: [[1]] }, "2026-12-01").matrix).toEqual(matrizPadrao());
  });

  it("aprovação inicia em rascunho, normaliza e a troca de período reabre", () => {
    const estado = estadoInicial("2026-12-01");
    expect(estado.approval?.status).toBe("rascunho");
    const publicado = normalizarEstado({ start: "2026-12-01", approval: { status: "publicado", by: "u", at: "2026-11-29T12:00:00.000Z" } }, "2026-12-01");
    expect(publicado.approval?.status).toBe("publicado");
    expect(normalizarEstado({ start: "2026-12-01", approval: { status: "x" } }, "2026-12-01").approval?.status).toBe("rascunho");
    expect(trocarPeriodo(publicado, "2027-01-01").approval?.status).toBe("rascunho");
  });

  it("resume cobertura abaixo da meta", () => {
    const estado = estadoInicial("2026-12-01");
    estado.staff = [{ name: "A", role: "Auxiliar", sector: "Salão", shift: "M", regime: "5x2 integral", start: "08:00", breakStart: "", breakEnd: "", end: "17:24", sunday: 1, schedule: Array(35).fill("T") }];
    estado.days[0]!.targets = Array(8).fill(1);
    expect(alertasCobertura(estado)[0]).toContain("1 dia(s)");
  });

  it("avisa setores sem colaboradores", () => {
    const base = estadoInicial("2026-12-01");
    base.staff = [{ name: "A", role: "Auxiliar", sector: "Salão", shift: "M", regime: "5x2 integral", start: "08:00", breakStart: "", breakEnd: "", end: "17:24", sunday: 1, schedule: Array(35).fill("T") }];
    expect(avisosEscala(base)).toEqual(["Cozinha: sem colaboradores", "Confeitaria: sem colaboradores", "Quiosque: sem colaboradores"]);
  });

  it("troca o período mantendo equipe/horários e zerando ocupação", () => {
    const estado = estadoInicial("2026-11-01");
    estado.days[0]!.pax = 200;
    estado.days[0]!.morning = 180;
    estado.days[0]!.targets = [5, 5, 5, 5, 5, 5, 5, 5];
    estado.rates.weekend = 150;
    estado.holidays["2026-11-15"] = true;
    estado.criticalPairs = [["A", "B"]];
    estado.extraPeople.push({ name: "X", phone: "", role: "", group: 2, days: [1, 2], notes: "" });
    estado.staff.push({ name: "A", role: "Auxiliar", sector: "Salão", shift: "M", regime: "5x2 integral", start: "06:00", breakStart: "10:00", breakEnd: "11:00", end: "15:24", sunday: 1, schedule: estado.days.map((_, d) => (d < 5 ? "T" : "F")) });

    const novo = trocarPeriodo(estado, "2026-12-01");

    expect(novo.start).toBe("2026-12-01");
    expect(novo.days).toHaveLength(35);
    expect(rotuloDia(novo, 0)).toBe("01/12");
    expect(novo.days[0]!.pax).toBe(0);
    expect(novo.days[0]!.morning).toBe(0);
    expect(novo.days[0]!.targets.every((v) => v === 0)).toBe(true);
    expect(novo.holidays).toEqual({});
    expect(novo.staff).toHaveLength(1);
    expect(novo.staff[0]!.start).toBe("06:00");
    expect(novo.staff[0]!.schedule).toEqual(estado.staff[0]!.schedule);
    expect(novo.staff[0]!.schedule).not.toBe(estado.staff[0]!.schedule);
    expect(novo.rates.weekend).toBe(150);
    expect(novo.criticalPairs).toEqual([["A", "B"]]);
    expect(novo.extraPeople[0]!.days).toEqual([1, 2]);
    expect(estado.start).toBe("2026-11-01");
    expect(estado.days[0]!.pax).toBe(200);
  });

  it("aplica horário excepcional só na data escolhida", () => {
    const estado = estadoInicial("2026-12-01");
    estado.staff.push({
      name: "A", role: "Auxiliar", sector: "Salão", shift: "M", regime: "5x2 integral",
      start: "08:00", breakStart: "", breakEnd: "", end: "17:24", sunday: 1,
      schedule: estado.days.map(() => "T"),
      overrides: { "2026-12-01": { start: "10:00", end: "12:00" } },
    });
    const presentes = (linha: ReturnType<typeof cobertura>[number], setor: number) => linha.setores[setor]!;
    const linhasDia1 = cobertura(estado, 0);
    expect(presentes(linhasDia1.find((l) => l.hora === "08:30")!, 1)).toBe(0);
    expect(presentes(linhasDia1.find((l) => l.hora === "10:30")!, 1)).toBe(1);
    expect(presentes(linhasDia1.find((l) => l.hora === "12:00")!, 1)).toBe(0);
    const linhasDia2 = cobertura(estado, 1);
    expect(presentes(linhasDia2.find((l) => l.hora === "08:30")!, 1)).toBe(1);
  });

  it("normaliza exceções de horário por data e descarta horários inválidos", () => {
    const normalizado = normalizarEstado({
      start: "2026-12-01",
      staff: [{
        name: "A", sector: "Salão", shift: "M",
        schedule: Array(35).fill("T"),
        overrides: {
          "2026-12-01": { start: "08:00", end: "12:00" },
          "2026-12-02": { start: "25:99" },
        },
      }],
    }, "2026-12-01");
    expect(normalizado.staff[0]!.overrides?.["2026-12-01"]).toEqual({ start: "08:00", end: "12:00" });
    expect(normalizado.staff[0]!.overrides?.["2026-12-02"]).toBeUndefined();
  });
});

describe("cobertura da escala mensal", () => {
  it("desconta extras só na data e no turno reservados, sem compensar outro setor", () => {
    const s = estadoInicial("2026-12-01");
    s.days[0]!.targets[5] = 3;
    s.days[1]!.targets[5] = 1;
    for (const [index, group] of [5, 5, 0, 0].entries()) {
      s.extraPeople.push({ name: "Extra " + index, phone: "", role: "", notes: "", days: [], group,
        bookings: { "2026-12-01": group } });
    }
    expect(alertasCobertura(s)[0]).toContain("2 dia(s) com cobertura abaixo da meta; 2");
    expect(balancoExtras(s, s.start).mes.abertos).toBe(2);
    expect(cobertura(s, 0).find(l => l.hora === "08:00")!.detalhes.find(d => d.setor === "Confeitaria")!.faixas[0]!.presentes).toHaveLength(2);
    s.extraPeople[2]!.bookings = { "2026-12-01": 5, "2026-12-02": 5 };
    expect(alertasCobertura(s)).toEqual([]);
    expect(balancoExtras(s, s.start).mes.abertos).toBe(0);
  });

  it("não acusa folga coletiva antes da entrada e mantém aviso em folga efetiva", () => {
    const s = estadoInicial("2026-12-01");
    s.staff.push({ name: "A", role: "Auxiliar", sector: "Quiosque", shift: "M", regime: "12x36",
      start: "07:00", end: "19:00", breakStart: "", breakEnd: "", sunday: 0,
      schedule: Array.from({ length: 35 }, (_, d) => d < 15 ? "—" : d === 15 ? "F" : "T") });
    expect(problemasEscala(s)).toEqual(["16/12: todos os colaboradores de folga"]);
  });

  it("não exige domingo de folga sem domingos aplicáveis no mês", () => {
    const s = estadoInicial("2026-12-01");
    s.staff.push({ name: "B", role: "Auxiliar", sector: "Quiosque", shift: "M", regime: "5x2 integral",
      start: "07:00", end: "16:24", breakStart: "11:00", breakEnd: "12:00", sunday: 0,
      schedule: Array.from({length: 35}, (_, d) => d >= 28 ? "T" : "—") });
    expect(problemasEscala(s)).toEqual([]);
    expect(validar(s)[0]!.alertas).toBe("OK");
  });
});

it("janeiro de 2027 segue as semanas do calendário e preserva 12x36",()=>{
  const estado=estadoInicial("2027-01-01");
  const pessoa={name:"A",role:"Auxiliar",sector:"Cozinha",shift:"M",regime:"5x2 integral",start:"07:30",breakStart:"14:00",breakEnd:"15:00",end:"16:54",sunday:1,
    schedule:Array.from({length:35},(_,d)=>[1,2,9,11,18,19,24,26,29].includes(d+1)?"F":"T")};
  const protegido=Array.from({length:35},(_,d)=>d%2?"T":"F");
  estado.staff=[pessoa,...Array.from({length:7},(_,i)=>({...pessoa,name:"P"+i,schedule:Array(35).fill("T")})),
    {...pessoa,name:"Plantão",regime:"12x36",schedule:[...protegido]}];
  expect(validar(estado)[0]!.alertas).toContain("03/01 a 09/01");
  expect(validar(estado)[0]!.alertas).toContain("10/01 a 16/01");
  gerarEscala(estado);
  for(const p of estado.staff.slice(0,8)) for(const d of [2,9,16,23])
    expect(p.schedule.slice(d,d+7).filter(x=>x==="F")).toHaveLength(2);
  expect(estado.staff[8]!.schedule).toEqual(protegido);
});

describe("Proposta coletiva de folgas", () => {
  function montar() {
    const s=estadoInicial("2027-01-01");
    s.staff=Array.from({length:10},(_,i)=>({
      name:"P"+i,role:"Auxiliar",sector:"Cozinha",shift:"M",regime:"5x2 integral",
      start:"08:00",breakStart:"12:00",breakEnd:"13:00",end:"17:24",sunday:1,
      schedule:Array<string>(35).fill("T")
    }));
    return s;
  }
  it("combina domingo e duas folgas semanais sem alterar a entrada ou duplicar o ajuste",()=>{
    const s=montar();
    const copia=JSON.stringify(s);
    const p=planejarFolgas(s,"2026-12-27");
    expect(p.restantes).toEqual([]);
    expect(p.mudancas).toHaveLength(80);
    expect(p.depois).toBe(p.antes);
    expect(p.semMeta).toBe(31);
    expect(JSON.stringify(s)).toBe(copia);
    expect(planejarFolgas(p.estado,"2026-12-27").mudancas).toHaveLength(0);
  });
  it("preserva datas passadas, dia atual, ajustes, pares proibidos e regimes protegidos",()=>{
    const s=montar();
    s.staff[0]!.regime="12x36";
    s.staff[1]!.overrides={"2027-01-08":{start:"07:15"}};
    s.staff[1]!.schedule[8]="FT";
    s.staff[1]!.schedule[9]="—";
    s.staff[2]!.schedule[6]="F";
    s.offPairs=[["P1","P2"]];
    const p=planejarFolgas(s,"2027-01-06",true,true);
    expect(p.estado.staff[0]!.schedule).toEqual(s.staff[0]!.schedule);
    expect(p.estado.staff[1]!.schedule.slice(0,10)).toEqual(s.staff[1]!.schedule.slice(0,10));
    expect(p.mudancas.every(m=>m.dia>=6)).toBe(true);
    expect(p.estado.staff[2]!.schedule[6]).toBe("F");
    expect(p.bloqueios.length).toBeGreaterThanOrEqual(1);
  });
  it("exibe impacto de reforços apenas quando solicitados e preserva o último posto",()=>{
    const s=montar();
    s.days.forEach(d=>d.targets[0]=10);
    expect(planejarFolgas(s,"2026-12-27").mudancas).toHaveLength(0);
    const p=planejarFolgas(s,"2026-12-27",true);
    expect(p.depois-p.antes).toBe(p.mudancas.length);
    expect(p.depois).toBeGreaterThanOrEqual(1);
    s.staff=s.staff.slice(0,1);
    expect(planejarFolgas(s,"2026-12-27",true).mudancas).toHaveLength(0);
  });
});

it("oferece interromper sequências longas sem retirar folgas existentes",()=>{
  const s=estadoInicial("2027-01-01");
  const schedule=Array<string>(35).fill("T");
  for (const dia of [3,4,15,16,17,18,24,25]) schedule[dia-1]="F";
  s.staff=Array.from({length:6},(_,i)=>({name:"C"+i,role:"Auxiliar",sector:"Cozinha",shift:"M",
    regime:i===0?"5x2 integral":"12x36",start:"08:00",end:"17:24",breakStart:"12:00",breakEnd:"13:00",
    schedule:i===0?schedule:Array<string>(35).fill("T"),sunday:1}));
  const plano=planejarFolgas(s,"2026-12-27",false,true);
  expect(plano.antesSequencias).toBe(1);
  expect(plano.sequencias).toBe(0);
  expect(plano.restantes).toEqual([]);
  expect(schedule.every((v,i)=>v!=="F" || plano.estado.staff[0]!.schedule[i]==="F")).toBe(true);
});
