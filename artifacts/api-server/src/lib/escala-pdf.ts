type Item = { str: string; transform: number[] };

export function lerGrade(items: Item[]) {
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
