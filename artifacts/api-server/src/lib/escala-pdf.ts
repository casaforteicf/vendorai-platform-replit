type Item = { str: string; transform: number[] };

function textoOrdenado(items: Item[]) {
  const cells = items.filter(i => i.str.trim()).map(i => ({
    x: i.transform[4]!, y: i.transform[5]!, t: i.str.trim()
  })).sort((a,b) => b.y-a.y);
  const rows: (typeof cells)[] = [];
  for (const cell of cells) {
    let row = rows.find(r => Math.abs(r[0]!.y-cell.y)<3);
    if (!row) { row=[]; rows.push(row); }
    row.push(cell);
  }
  rows.forEach(r => r.sort((a,b)=>a.x-b.x));
  const text = rows.map(r=>r.map(c=>c.t).join(" ")).join("\n").replace(/[ \t]+/g," ");
  return { rows, text };
}

export function lerDocumento(items: Item[]) {
  const { text } = textoOrdenado(items);
  const cab = text.match(/^(Confeitaria|Cozinha|Salão|Quiosque) *\| *Escala +5 *[×x] *2 *\| *(\d\d)\/(\d\d)\/(\d{4})$/im);
  if (!cab || !/HORÁRIOS DE PONTO/i.test(text)) return lerGrade(items);
  const first = Number(cab[2]), period = cab[4]+"-"+cab[3];
  if (!first || new Date(period+"-01T12:00:00Z").getUTCMonth()!==Number(cab[3])-1 ||
      first>new Date(Number(cab[4]),Number(cab[3]),0).getDate()) throw Error("Data inválida.");
  const horarios: Array<{name:string; opcoes:string[][]}> = [];
  let volante = "";
  for (const linha of text.split("\n")) {
    const titulo = linha.match(/^(.+?) +[—–-] +Folguista$/i);
    if (titulo) { volante = titulo[1]!; continue; }
    if (!/\d:\d/.test(linha)) continue;
    const m = linha.match(/^(.+?) +([012]\d:[0-5]\d) +([012]\d:[0-5]\d) +([012]\d:[0-5]\d) +([012]\d:[0-5]\d)$/);
    if (!m) throw Error("Confira as quatro marcações de ponto.");
    const horas = m.slice(2);
    if (horas.some((v,i)=>v>="24:00" || (i>0 && v<=horas[i-1]!))) throw Error("Horários inválidos.");
    const name = volante || m[1]!;
    const anterior = horarios.find(h=>h.name===name);
    if (volante && !/^(Manhã|Noite|Tarde)$/i.test(m[1]!)) throw Error("Turno não reconhecido.");
    if (anterior && volante) anterior.opcoes.push(horas);
    else if (!anterior) horarios.push({name,opcoes:[horas]});
    else throw Error("Nome repetido.");
  }
  if (!horarios.length || horarios.length>500) throw Error("Confira a lista de horários.");
  const setor = cab[1]!;
  return { period, first, sector:setor[0]!.toUpperCase()+setor.slice(1).toLowerCase(), horarios };
}

export function lerGrade(items: Item[]) {
  const { rows, text } = textoOrdenado(items);
  const period = text.match(/Escala de (\d{1,2}) a (\d{1,2}) de (\S+) de (\d{4})/i);
  const sector = text.match(/A&B\s*\/\s*(QUIOSQUE|SALÃO|COZINHA|CONFEITARIA)/i)?.[1];
  const total = text.match(/(\d+) folgas? no período/i);
  if (!period || !sector || !total || !/branco\s*=\s*dia de trabalho/i.test(text)) throw Error("Formato de escala não reconhecido. Use o PDF com texto, datas e legenda de folgas.");
  const month = "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split(" ").indexOf(period[3]!.toLowerCase())+1;
  const first=Number(period[1]), last=Number(period[2]);
  if (!month || first<1 || last<first || last>new Date(Number(period[4]),month,0).getDate()) throw Error("Período inválido.");
  const days=rows.map(row=>row.filter(c=>/^\d{1,2}$/.test(c.t))).find(r=>r.length===last-first+1 && r.every((d,i)=>Number(d.t)===first+i));
  if (!days) throw Error("Colunas de datas incompletas.");
  const staff=[];
  let count=0;
  for(const row of rows) {
    const line=row.map(c=>c.t).join(" ").replace(/\s+/g," ");
    if (!/\d{1,2}:\d{2}/.test(line)) continue;
    const m=line.match(/^(.+?) ([MNPE]) (12x36|5x2 integral|5x2 parcial) (\d\d:\d\d)\s*[-–—]\s*(\d\d:\d\d)(?: F)*$/i);
    if (!m) throw Error("Não foi possível alinhar nome, turno e horário.");
    const schedule=days.map(()=>"T");
    for (const cell of row.filter(c=>c.t==="F")) {
      const index=days.findIndex(d=>Math.abs(d.x-cell.x)<9);
      if(index<0 || schedule[index]==="F") throw Error("Folga fora da coluna esperada.");
      schedule[index]="F";
      count++;
    }
    staff.push({name:m[1]!,shift:m[2]!.toUpperCase(),regime:m[3]!.toLowerCase(),start:m[4]!,end:m[5]!,schedule});
  }
  if (!staff.length || staff.length>500 || count!==Number(total[1])) throw Error("A quantidade de folgas não confere com o rodapé do PDF.");
  return {period:period[4]+"-"+String(month).padStart(2,"0"),first,last,sector:sector[0]!.toUpperCase()+sector.slice(1).toLowerCase(),staff,count};
}
