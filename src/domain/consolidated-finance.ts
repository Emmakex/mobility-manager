// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure management reporting from reviewed, normalized records; no accounting or payment writes.
import {MAX_CENTS} from "./finance.ts";
const lines=["transport","owned-sales","brokerage"] as const;
type Line=typeof lines[number];
type Operation=Readonly<{
 id:string;on:string;line:Line;status:"recorded"|"draft"|"cancelled";
 netRevenueCents:number|null;directCostCents:number|null;warrantyReserveCents:number|null;
}>;
type Expense=Readonly<{
 id:string;on:string;line:Line|"shared";status:"recorded"|"draft"|"cancelled";
 costCents:number|null;kind:"overhead"|"maintenance";
}>;
export type ConsolidationInput=Readonly<{
 from:string;through:string;operations:readonly Operation[];expenses:readonly Expense[];
 sharedAllocationBps:Readonly<Record<Line,number>>;
}>;
function day(s:string){
 if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<"2000-01-01"||s>"2099-12-31")throw new RangeError("invalid date");
 const t=Date.parse(s+"T00:00:00Z");
 if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==s)throw new RangeError("invalid date");
 return t;
}
function id(v:string){
 if(typeof v!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v))throw new RangeError("invalid identifier");
 return v;
}
function amount(v:number|null){
 if(v!==null&&(!Number.isSafeInteger(v)||v<0||v>MAX_CENTS))throw new RangeError("invalid monetary amount");
 return v;
}
function status(s:string){if(!["recorded","draft","cancelled"].includes(s))throw new RangeError("invalid record status");}
function bucket(){return {operations:0,knownRevenueCents:0,knownDirectCostCents:0,knownWarrantyReserveCents:0,
 knownOverheadCents:0,knownMaintenanceCents:0,missingRevenue:0,missingDirectCost:0,missingWarrantyReserve:0,missingExpense:0,allocatedSharedCents:0};}
type Bucket=ReturnType<typeof bucket>;
function result(b:Bucket,sharedComplete:boolean){
 const complete=b.missingRevenue+b.missingDirectCost+b.missingWarrantyReserve+b.missingExpense===0&&sharedComplete;
 const revenue=b.missingRevenue===0?b.knownRevenueCents:null;
 const direct=b.missingDirectCost===0?b.knownDirectCostCents:null;
 const directMargin=revenue!==null&&direct!==null?revenue-direct:null;
 const operating=complete?b.knownRevenueCents-b.knownDirectCostCents-b.knownWarrantyReserveCents-b.knownOverheadCents-b.knownMaintenanceCents-b.allocatedSharedCents:null;
 return {...b,netRevenueCents:revenue,directCostCents:direct,directMarginCents:directMargin,estimatedOperatingResultCents:operating,complete};
}
export function consolidateFinance(x:ConsolidationInput){
 const from=day(x.from),through=day(x.through);
 if(from>through)throw new RangeError("invalid report period");
 if(!Array.isArray(x.operations)||x.operations.length>5000||!Array.isArray(x.expenses)||x.expenses.length>5000)throw new RangeError("invalid snapshot size");
 if(Object.keys(x.sharedAllocationBps).length!==3||lines.some(l=>!Number.isSafeInteger(x.sharedAllocationBps[l])||x.sharedAllocationBps[l]<0||x.sharedAllocationBps[l]>10000)||lines.reduce((n,l)=>n+x.sharedAllocationBps[l],0)!==10000)throw new RangeError("shared allocation must sum to 10000 bps");
 const buckets:Record<Line,Bucket>={transport:bucket(),"owned-sales":bucket(),brokerage:bucket()};
 const seen=new Set<string>();let shared=0,missingShared=0,excluded=0;
 function claim(v:string){id(v);if(seen.has(v))throw new RangeError("duplicate source identifier");seen.add(v);}
 const ops:readonly Operation[]=x.operations;
 const expenses:readonly Expense[]=x.expenses;
 for(const r of ops){
   claim(r.id);const on=day(r.on);status(r.status);
   if(!lines.includes(r.line))throw new RangeError("invalid business line");
   const revenue=amount(r.netRevenueCents),cost=amount(r.directCostCents),reserve=amount(r.warrantyReserveCents);
   if(r.line==="transport"&&reserve!==0)throw new RangeError("transport warranty reserve must be zero");
   if(on<from||on>through||r.status!=="recorded"){excluded++;continue;}
   const b=buckets[r.line];b.operations++;
   if(revenue===null)b.missingRevenue++;else b.knownRevenueCents+=revenue;
   if(cost===null)b.missingDirectCost++;else b.knownDirectCostCents+=cost;
   if(reserve===null)b.missingWarrantyReserve++;else b.knownWarrantyReserveCents+=reserve;
 }
 for(const r of expenses){
   claim(r.id);const on=day(r.on);status(r.status);
   if(r.line!=="shared"&&!lines.includes(r.line))throw new RangeError("invalid expense line");
   if(r.kind!=="overhead"&&r.kind!=="maintenance")throw new RangeError("invalid expense kind");
   if(r.kind==="maintenance"&&r.line!=="transport")throw new RangeError("fleet maintenance must belong to transport");
   const cost=amount(r.costCents);
   if(on<from||on>through||r.status!=="recorded"){excluded++;continue;}
   if(r.line==="shared"){if(cost===null)missingShared++;else shared+=cost;continue;}
   const b=buckets[r.line];
   if(cost===null)b.missingExpense++;
   else if(r.kind==="maintenance")b.knownMaintenanceCents+=cost;
   else b.knownOverheadCents+=cost;
 }
 // Largest remainder allocation with stable order: distributes each cent exactly once.
 const shares=lines.map((l,i)=>({line:l,i,whole:Number(BigInt(shared)*BigInt(x.sharedAllocationBps[l])/10000n),
 remainder:Number(BigInt(shared)*BigInt(x.sharedAllocationBps[l])%10000n)}));
 let residual=shared-shares.reduce((n,s)=>n+s.whole,0);
 shares.sort((a,b)=>b.remainder-a.remainder||a.i-b.i);
 for(const s of shares){buckets[s.line].allocatedSharedCents=s.whole+(residual>0?1:0);if(residual>0)residual--;}
 const total=bucket();
 for(const l of lines){const b=buckets[l];for(const k of Object.keys(total) as (keyof Bucket)[])total[k]+=b[k];}
 const reports=lines.map(l=>({line:l,...result(buckets[l],missingShared===0||x.sharedAllocationBps[l]===0)}));
 return {currency:"EUR",taxBasis:"operator-normalized-net-of-VAT",from:x.from,through:x.through,
   lines:reports,total:result(total,missingShared===0),knownSharedCostCents:shared,missingSharedCost:missingShared,
   excludedRecords:excluded,requiresReview:true,basis:"provided-recorded-management-data-only",
   warnings:[...(missingShared||!reports.every(r=>r.complete)?["incomplete amounts; affected results unavailable"]:[]),
     "source completeness and disjoint cost classification require review"],
   excludes:["cash receipts and payments","VAT settlement","income tax","depreciation","owner remuneration","unrealized stock value","unrecorded expenses"]};
}
