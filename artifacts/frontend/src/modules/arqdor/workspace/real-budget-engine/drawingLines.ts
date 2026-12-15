import type { Drawing } from "../design-studio/StudioDrawing";

export type DrawingLine = {key:string;item:string;quantity:number;unit:"un"|"m²";description:string};

export function drawingLines(drawing:Drawing,projectId:string): DrawingLine[] {
  const room=drawing.interior;
  if(!room || !projectId || drawing.projectId!==projectId || room.projectId!==projectId || !room.roomId.trim())
    throw Error("Abra um ambiente deste projeto antes de importar.");
  const lines:DrawingLine[]=[];
  const walls=room.walls;
  const title=room.name.trim().slice(0,95);
  const measure=(key:string,label:string,area:number,description:string)=>{
    const quantity=Math.round(area*100)/100;
    if(Number.isFinite(quantity) && quantity>=0.01) lines.push({key,item:title+" · "+label,quantity,unit:"m²",description});
  };
  // Only infer floor and ceiling from a closed axis-aligned rectangle.
  const rectangle=walls.length===4 && walls.every((w,i)=>{
    const n=walls[(i+1)%4];
    const dx=w.x2-w.x1,dy=w.y2-w.y1;
    return w.x2===n.x1 && w.y2===n.y1 && ((dx===0 && dy!==0 && n.y2===n.y1) ||
      (dy===0 && dx!==0 && n.x2===n.x1));
  });
  if(rectangle){
    const lengths=walls.slice(0,2).map(w=>Math.hypot(w.x2-w.x1,w.y2-w.y1));
    const dims=lengths.map(v=>v.toLocaleString("pt-BR",{maximumFractionDigits:4})).join(" × ")+" m";
    measure("floor","Piso",lengths[0]*lengths[1],dims+" · Área bruta, sem perdas.");
    measure("ceiling","Forro",lengths[0]*lengths[1],dims+" · Projeção horizontal.");
  }
  measure("walls","Paredes",walls.reduce((a,w)=>a+Math.hypot(w.x2-w.x1,w.y2-w.y1)*w.heightM,0),
    "Uma face por parede, sem descontos de portas e janelas.");
  const seen=new Set<string>();
  drawing.items.forEach((block,i)=>{
    if(block.roomId!==room.roomId || !block.id || seen.has(block.id)) throw Error("Revise os identificadores dos móveis.");
    seen.add(block.id);
    lines.push({key:"block:"+block.id,item:title+" · Móvel "+(i+1),quantity:1,unit:"un",
      description:[block.widthMm,block.depthMm,block.heightMm].join(" × ")+" mm (largura × profundidade × altura). Volume de estudo."});
  });
  return lines;
}
