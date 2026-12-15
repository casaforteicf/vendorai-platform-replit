import {it,expect} from "vitest";
import {drawingLines} from "./drawingLines";
import {empty} from "../design-studio/StudioDrawing";
import {buildRectangularRoom} from "../design-studio/interior-environment";
const interior=buildRectangularRoom({projectId:"A",name:"Sala",widthM:4,depthM:3,heightM:2.7,thicknessM:0.14});
const block={roomId:interior.roomId,id:"x",xMm:0,yMm:0,widthMm:1000,depthMm:500,heightMm:900,rotationDeg:0 as const};
const draft={...empty("A"),interior,items:[block]};
it("mede uma face das paredes, piso, forro e móveis",()=>{
 const lines=drawingLines(draft,"A");
 expect(lines.map(l=>l.quantity)).toEqual([12,12,37.8,1]);
 expect(lines[3].description).toContain("1000 × 500 × 900");
});
it("não inventa piso para paredes abertas",()=>{
 expect(drawingLines({...draft,interior:{...interior,walls:interior.walls.slice(1)}},"A").map(l=>l.key)).toEqual(["walls","block:x"]);
});
it("bloqueia projetos divergentes e móveis repetidos",()=>{
 expect(()=>drawingLines(draft,"B")).toThrow();
 expect(()=>drawingLines({...draft,items:[block,block]},"A")).toThrow();
});
