export interface TariffDay {
 date:string; categoryId:string; ratePlanId:string;
 baseRateCents:number; minRateCents:number; maxRateCents:number;
 incrementalCostCents:number|null; costSource:"provisional"|"actual"|"missing";
 channelFeeFraction:number; locked:boolean;
}
export function validateTariffDay(row:TariffDay):TariffDay {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(row.date)||!Number.isFinite(Date.parse(row.date))||new Date(row.date).toISOString().slice(0,10)!==row.date) throw new Error("Invalid date");
 if(!row.categoryId.trim()||!row.ratePlanId.trim()) throw new Error("Missing category or rate plan");
 const amounts=[row.baseRateCents,row.minRateCents,row.maxRateCents];
 if(amounts.some(v=>!Number.isSafeInteger(v)||v<=0)||row.minRateCents>row.baseRateCents||row.baseRateCents>row.maxRateCents) throw new Error("Invalid tariff bounds");
 if(!["provisional","actual","missing"].includes(row.costSource)) throw new Error("Invalid cost source");
 if(row.incrementalCostCents!==null&&(!Number.isSafeInteger(row.incrementalCostCents)||row.incrementalCostCents<0)) throw new Error("Invalid cost");
 if((row.costSource==="missing")!==(row.incrementalCostCents===null)) throw new Error("Inconsistent cost provenance");
 if(!Number.isFinite(row.channelFeeFraction)||row.channelFeeFraction<0||row.channelFeeFraction>=1) throw new Error("Invalid channel fee");
 return row;
}
export function tariffReadiness(row:TariffDay) {
 validateTariffDay(row);
 const floor=row.incrementalCostCents===null?null:Math.ceil(row.incrementalCostCents/(1-row.channelFeeFraction));
 return {floor,scenarioAllowed:!row.locked&&floor!==null&&floor<=row.maxRateCents,
 publicationAllowed:false,reason:row.locked?"locked":row.costSource==="missing"?"missing_cost":row.costSource==="provisional"?"provisional_cost":"requires_approval_and_verified_provider"};
}
