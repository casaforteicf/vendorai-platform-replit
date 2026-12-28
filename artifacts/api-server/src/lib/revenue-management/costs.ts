/** All monetary values are BRL cents. Costs must be mutually exclusive. */
export interface CostInputs {
 fixedDaily: number; openingDaily: number; adultCost: number;
 childCosts: { count: number; unitCost: number }[];
 adults: number; rooms: { count: number; unitCost: number }[];
 staffingSteps: { abovePax: number; additionalCost: number }[];
}
export function composeDailyCosts(x: CostInputs) {
 const values = [x.fixedDaily,x.openingDaily,x.adultCost,x.adults,...x.childCosts.flatMap(c=>[c.count,c.unitCost]),...x.rooms.flatMap(r=>[r.count,r.unitCost]),...x.staffingSteps.flatMap(s=>[s.abovePax,s.additionalCost])];
 if(values.some(v=>!Number.isFinite(v)||v<0)) throw new Error("Invalid cost input");
 const counts=[x.adults,...x.childCosts.map(c=>c.count),...x.rooms.map(r=>r.count)];
 if(counts.some(v=>!Number.isInteger(v))) throw new Error("Invalid counts");
 const pax=x.adults+x.childCosts.reduce((s,c)=>s+c.count,0);
 const guestCost=x.adults*x.adultCost+x.childCosts.reduce((s,c)=>s+c.count*c.unitCost,0);
 const roomCost=x.rooms.reduce((s,r)=>s+r.count*r.unitCost,0);
 const staffing=x.staffingSteps.reduce((s,r)=>s+(pax>r.abovePax?r.additionalCost:0),0);
 const variable=guestCost+roomCost+staffing;
 return {pax,guestCost,roomCost,staffing,variable,total:x.fixedDaily+x.openingDaily+variable};
}
