// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure inventory snapshot and proposed transitions, not purchase, booking or sale authority.
import {MAX_CENTS} from "./finance.ts";
type Status="intake"|"preparation"|"listed"|"reserved"|"sold"|"withdrawn";
type Common=Readonly<{id:string;vehicleKey:string;revision:number;enteredOn:string;lastEventOn:string;
  status:Status;targetNetPriceCents:number;buyerId:string|null}>;
export type StockItem=Common&(
 Readonly<{mode:"owned";purchaseCents:number;investedDirectCents:number}>
 |Readonly<{mode:"brokerage";investedDirectCents:number;commissionBps:number}>
);
type Event=(
 {kind:"prepare"}|{kind:"list"}|{kind:"reserve";buyerId:string}
 |{kind:"release"}|{kind:"record-sold"}|{kind:"withdraw"}
)&{on:string;expectedRevision:number};
function integer(v:number,min:number,max:number,name:string){
 if(!Number.isSafeInteger(v)||v<min||v>max)throw new RangeError(name+" outside permitted range");
 return v;
}
function id(v:string){
 if(typeof v!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v))throw new RangeError("invalid identifier");
 return v;
}
function day(s:string){
 if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<"2000-01-01"||s>"2099-12-31")throw new RangeError("invalid date");
 const t=Date.parse(s+"T00:00:00Z");
 if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==s)throw new RangeError("invalid date");
 return t/86400000;
}
function validate(x:StockItem){
 id(x.id);id(x.vehicleKey);
 integer(x.revision,0,Number.MAX_SAFE_INTEGER-1,"revision");
 if(day(x.enteredOn)>day(x.lastEventOn))throw new RangeError("invalid event history");
 if(!["intake","preparation","listed","reserved","sold","withdrawn"].includes(x.status))throw new RangeError("invalid status");
 if(x.status==="reserved"||x.status==="sold"){
   if(x.buyerId===null)throw new RangeError("buyer required");
   id(x.buyerId);
 }else if(x.buyerId!==null)throw new RangeError("unexpected buyer");
 integer(x.targetNetPriceCents,1,MAX_CENTS,"targetNetPriceCents");
 integer(x.investedDirectCents,0,MAX_CENTS,"investedDirectCents");
 if(x.mode==="owned"){
   integer(x.purchaseCents,1,MAX_CENTS,"purchaseCents");
   if("commissionBps" in x)throw new RangeError("mixed stock mode");
 }else if(x.mode==="brokerage"){
   integer(x.commissionBps,0,10000,"commissionBps");
   if("purchaseCents" in x)throw new RangeError("brokerage cannot contain purchase price");
 }else throw new RangeError("invalid mode");
}
export function proposeStockTransition(item:StockItem,event:Event):StockItem{
 validate(item);
 if(event.expectedRevision!==item.revision)throw new Error("stale revision");
 if(day(event.on)<day(item.lastEventOn))throw new Error("out of order event");
 const next={...item,revision:item.revision+1,lastEventOn:event.on};
 if(event.kind==="prepare"&&item.status==="intake")return Object.freeze({...next,status:"preparation"});
 if(event.kind==="list"&&(item.status==="intake"||item.status==="preparation"))return Object.freeze({...next,status:"listed"});
 if(event.kind==="reserve"&&item.status==="listed")return Object.freeze({...next,status:"reserved",buyerId:id(event.buyerId)});
 if(event.kind==="release"&&item.status==="reserved")return Object.freeze({...next,status:"listed",buyerId:null});
 if(event.kind==="record-sold"&&item.status==="reserved")return Object.freeze({...next,status:"sold"});
 if(event.kind==="withdraw"&&["intake","preparation","listed"].includes(item.status))return Object.freeze({...next,status:"withdrawn",buyerId:null});
 throw new Error("invalid stock transition");
}
export function summarizeInventory(items:readonly StockItem[],asOf:string,capitalLimitCents:number,agingDays:number){
 const today=day(asOf),limit=integer(capitalLimitCents,0,MAX_CENTS,"capitalLimitCents");
 integer(agingDays,1,730,"agingDays");
 if(!Array.isArray(items)||items.length>5000)throw new RangeError("invalid inventory snapshot");
 const records:readonly StockItem[]=items;
 const ids=new Set<string>(),activeVehicles=new Set<string>();
 const counts:Record<Status,number>={intake:0,preparation:0,listed:0,reserved:0,sold:0,withdrawn:0};
 let owned=0,brokerage=0,ownedCapital=0,brokerageExpenses=0,ownedTarget=0,brokerageFees=0;
 const agingIds:string[]=[];
 for(const item of records){
   validate(item);
   if(ids.has(item.id)||day(item.lastEventOn)>today)throw new RangeError("duplicate or future stock record");
   ids.add(item.id);counts[item.status]++;
   // Withdrawn owned units may still tie up capital; exclude only documented sold status.
   // Withdrawn brokerage has no active listing; its incurred costs remain visible.
   if(item.status==="sold")continue;
   if(activeVehicles.has(item.vehicleKey))throw new RangeError("duplicate unsold vehicle");
   activeVehicles.add(item.vehicleKey);
   if(item.status!=="withdrawn"&&today-day(item.enteredOn)>=agingDays)agingIds.push(item.id);
   if(item.mode==="owned"){
     owned++;ownedCapital+=item.purchaseCents+item.investedDirectCents;
     if(item.status!=="withdrawn")ownedTarget+=item.targetNetPriceCents;
   }else{
     brokerage++;brokerageExpenses+=item.investedDirectCents;
     if(item.status!=="withdrawn")brokerageFees+=Number(BigInt(item.targetNetPriceCents)*BigInt(item.commissionBps)/10000n);
   }
 }
 const capitalUsed=ownedCapital+brokerageExpenses;
 return {currency:"EUR",taxBasis:"operator-normalized-net-of-VAT",asOf,counts,
   unsoldOwnedCount:owned,unsoldBrokerageCount:brokerage,ownedCapitalCents:ownedCapital,
   brokerageIncurredCostCents:brokerageExpenses,capitalUsedCents:capitalUsed,capitalLimitCents:limit,
   capitalHeadroomCents:limit-capitalUsed,overCapitalLimit:capitalUsed>limit,
   ownedTargetSaleCents:ownedTarget,estimatedBrokerageFeeCents:brokerageFees,agingStockIds:agingIds.sort(),
   requiresReview:true,basis:"provided-records-only",
   excludes:["actual cash balances","settlement and payment","committed future expenses","tax determination","proof of title","purchase and sale authorization"]};
}
