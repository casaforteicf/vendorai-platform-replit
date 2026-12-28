/** Contract only. No HITS endpoint or authentication is assumed. */
export interface InventoryRow { date:string; categoryId:string; capacity:number; booked:number; adults:number|null; children:number|null }
export interface RateRow { date:string; categoryId:string; ratePlanId:string; amountCents:number; currency:"BRL" }
export interface ReservationProvider {
 readInventory(from:string,to:string):Promise<InventoryRow[]>;
 readRates(from:string,to:string):Promise<RateRow[]>;
}
export interface AuthorizedRatePublisher {
 publishRate(rate:RateRow, idempotencyKey:string):Promise<void>;
 readRates(from:string,to:string):Promise<RateRow[]>;
}
