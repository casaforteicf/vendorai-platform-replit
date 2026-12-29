// AJ pilot. Server-only. No rate or reservation writes.
export async function hitsPreview(date:string,env=process.env,request=fetch){
 const [secret,propertyId,tenant,code,user,client]=["SECRET","PROPERTY_ID","TENANT","PROPERTY_CODE","USER_ID","CLIENT_ID"].map(k=>env["AJ_HITS_"+k]);
 if(!secret||!propertyId||!tenant||!code||!user||!client)return null;
 const base="https://api.hitspms.net";
 const options={redirect:"error" as const,signal:AbortSignal.timeout(12000)};
 const auth=await request(base+"/Authorize",{...options,method:"POST",headers:{"X-API-VERSION":"1","Content-Type":"application/json"},body:JSON.stringify({secret,propertyId,scopes:["ChannelMgr"]})});
 if(!auth.ok)throw Error("HITS auth");
 const {token}=await auth.json() as {token:string};
 if(!token||typeof token!=="string")throw Error("HITS token");
 const query=new URLSearchParams({IniDate:date,FinDate:date,Page:"1",Size:"10"});
 const res=await request(base+"/Datashare/ChannelManager/OccupationInventory?"+query,{...options,headers:{Authorization:"Bearer "+token,"X-API-VERSION":"1","X-API-TENANT-NAME":tenant,"X-API-PROPERTY-CODE":code,"X-API-PARTNER-USERID":user,"X-Client-Id":client}});
 if(!res.ok)throw Error("HITS inventory");
 const rows=await res.json();
 if(!Array.isArray(rows)||rows.length!==1||String(rows[0].propertyId)!==code||rows[0].date?.slice(0,10)!==date||!Number.isInteger(rows[0].occ)||rows[0].occ<0)throw Error("HITS mismatch");
 return {date,booked:rows[0].occ as number};
}
