/** Baseline from observed snapshots, not a trained demand model. */
export interface OccupancySnapshot { capturedAt: string; booked: number }
export function forecastPickup(capacity:number, daysRemaining:number, snapshots:OccupancySnapshot[]) {
 if(!Number.isInteger(capacity)||capacity<1||!Number.isFinite(daysRemaining)||daysRemaining<0) throw new Error("Invalid horizon");
 const rows=snapshots.map(s=>({t:Date.parse(s.capturedAt),booked:s.booked})).sort((a,b)=>a.t-b.t);
 if(rows.some(r=>!Number.isFinite(r.t)||!Number.isInteger(r.booked)||r.booked<0||r.booked>capacity)) throw new Error("Invalid snapshot");
 if(rows.length<2) return {status:"insufficient_history" as const};
 const first=rows[0]!,last=rows[rows.length-1]!;
 const elapsed=(last.t-first.t)/86400000;
 if(elapsed<=0) return {status:"insufficient_history" as const};
 const netPickup=(last.booked-first.booked)/elapsed;
 const forecast=Math.max(0,Math.min(capacity,last.booked+netPickup*daysRemaining));
 return {status:"baseline" as const, booked:last.booked,netPickup,forecast,confidence:"unvalidated" as const};
}
