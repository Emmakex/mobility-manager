// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure cash forecast from an end-of-day opening balance and reviewed obligations.
// No bank access, payments, reminders or CRM writes.
import {MAX_CENTS} from "./finance.ts";
type Line="transport"|"owned-sales"|"brokerage"|"shared";
export type CashObligation=Readonly<{
 id:string;line:Line;direction:"in"|"out";issuedOn:string;dueOn:string;
 grossCents:number;status:"recorded"|"draft"|"cancelled";
 settlements:readonly Readonly<{id:string;on:string;amountCents:number}>[];
}>;
export type TreasuryInput=Readonly<{
 asOf:string;through:string;openingBalanceCents:number;minimumBufferCents:number;
 expectedCollectionBps:number;obligations:readonly CashObligation[];
}>;
const DAY=86400000;
function day(s:string){
 if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<"2000-01-01"||s>"2099-12-31")throw new RangeError("invalid date");
 const t=Date.parse(s+"T00:00:00Z");
 if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==s)throw new RangeError("invalid date");
 return t;
}
function date(t:number){return new Date(t).toISOString().slice(0,10);}
function integer(v:number,min:number,max:number,name:string){
 if(!Number.isSafeInteger(v)||v<min||v>max)throw new RangeError(name+" outside permitted range");
 return v;
}
function id(v:string){
 if(typeof v!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v))throw new RangeError("invalid identifier");
 return v;
}
type Daily={receiptsCents:number;paymentsCents:number};
export function forecastTreasury(x:TreasuryInput){
 const start=day(x.asOf),end=day(x.through);
 if(end<=start||end-start>366*DAY)throw new RangeError("forecast must cover 1 to 366 future days");
 const opening=integer(x.openingBalanceCents,-MAX_CENTS,MAX_CENTS,"openingBalanceCents");
 const buffer=integer(x.minimumBufferCents,0,MAX_CENTS,"minimumBufferCents");
 const collection=integer(x.expectedCollectionBps,0,10000,"expectedCollectionBps");
 if(!Array.isArray(x.obligations)||x.obligations.length>5000)throw new RangeError("invalid obligations snapshot");
 const records:readonly CashObligation[]=x.obligations;
 const ids=new Set<string>(),settlementIds=new Set<string>(),calendar=new Map<number,Daily>();
 const aged={receivableCents:0,payableCents:0,overdueReceivableCents:0,overduePayableCents:0,dueTodayReceivableCents:0,dueTodayPayableCents:0};
 let excluded=0,futureReceivables=0,forecastUncollected=0,totalSettlements=0;
 const pending:{id:string;line:Line;direction:"in"|"out";dueOn:string;outstandingCents:number;overdue:boolean}[]=[];
 for(const o of records){
   id(o.id);if(ids.has(o.id))throw new RangeError("duplicate obligation");ids.add(o.id);
   if(!["transport","owned-sales","brokerage","shared"].includes(o.line)||!["in","out"].includes(o.direction)||!["recorded","draft","cancelled"].includes(o.status))throw new RangeError("invalid obligation");
   const issued=day(o.issuedOn),due=day(o.dueOn);
   if(due<issued)throw new RangeError("due date precedes issue");
   const gross=integer(o.grossCents,1,MAX_CENTS,"grossCents");
   if(!Array.isArray(o.settlements)||o.settlements.length>5000)throw new RangeError("invalid settlement list");
   totalSettlements+=o.settlements.length;
   if(totalSettlements>20000)throw new RangeError("settlement snapshot too large");
   const settlements:CashObligation["settlements"]=o.settlements;
   let paid=0;
   for(const s of settlements){
     id(s.id);if(settlementIds.has(s.id))throw new RangeError("duplicate settlement");settlementIds.add(s.id);
     const on=day(s.on);if(on<issued||on>start)throw new RangeError("settlement outside as-of period");
     paid+=integer(s.amountCents,1,MAX_CENTS,"settlement amount");
     if(paid>gross)throw new RangeError("overpayment requires reconciliation");
   }
   if(o.status!=="recorded"){if(paid!==0)throw new RangeError("inactive obligation has settlement");excluded++;continue;}
   if(issued>start)throw new RangeError("recorded obligation issued after snapshot");
   const outstanding=gross-paid;
   if(outstanding===0)continue;
   pending.push({id:o.id,line:o.line,direction:o.direction,dueOn:o.dueOn,outstandingCents:outstanding,overdue:due<start});
   if(o.direction==="in"){
     aged.receivableCents+=outstanding;
     if(due<start)aged.overdueReceivableCents+=outstanding;
     if(due===start)aged.dueTodayReceivableCents+=outstanding;
   }else{
     aged.payableCents+=outstanding;
     if(due<start)aged.overduePayableCents+=outstanding;
     if(due===start)aged.dueTodayPayableCents+=outstanding;
   }
   // Do not assume overdue or same-day receivables will arrive tomorrow.
   // Their collection requires explicit rescheduling in a later reviewed snapshot.
   // Outstanding overdue or same-day payments are conservatively due on the first forecast day.
   if(o.direction==="in"&&due<=start){forecastUncollected+=outstanding;continue;}
   const projected=Math.max(due,start+DAY);
   if(projected>end)continue;
   const d=calendar.get(projected)??{receiptsCents:0,paymentsCents:0};
   if(o.direction==="in"){
     futureReceivables+=outstanding;
     const expected=Number(BigInt(outstanding)*BigInt(collection)/10000n);
     d.receiptsCents+=expected;forecastUncollected+=outstanding-expected;
   }else d.paymentsCents+=outstanding;
   calendar.set(projected,d);
 }
 let balance=opening,lowest=opening,lowestOn=x.asOf,firstBelowBufferOn:string|null=opening<buffer?x.asOf:null;
 let receipts=0,payments=0;
 const days:{on:string;receiptsCents:number;paymentsCents:number;closingBalanceCents:number;preReceiptBalanceCents:number}[]=[];
 for(let t=start+DAY;t<=end;t+=DAY){
   const d=calendar.get(t)??{receiptsCents:0,paymentsCents:0};
   receipts+=d.receiptsCents;payments+=d.paymentsCents;
   // Conservative intraday ordering: payments before uncertain receipts.
   const preReceiptBalance=balance-d.paymentsCents;
   if(preReceiptBalance<lowest){lowest=preReceiptBalance;lowestOn=date(t);}
   if(preReceiptBalance<buffer&&firstBelowBufferOn===null)firstBelowBufferOn=date(t);
   balance=preReceiptBalance+d.receiptsCents;
   days.push({on:date(t),...d,closingBalanceCents:balance,preReceiptBalanceCents:preReceiptBalance});
 }
 pending.sort((a,b)=>a.dueOn.localeCompare(b.dueOn)||a.id.localeCompare(b.id));
 return {currency:"EUR",cashBasis:"gross-cash-including-reviewed-taxes",asOf:x.asOf,through:x.through,
   openingBalanceCents:opening,minimumBufferCents:buffer,expectedCollectionBps:collection,
   outstanding:aged,pending,excludedRecords:excluded,
   forecast:{scheduledReceivablesCents:futureReceivables,expectedReceiptsCents:receipts,
     scheduledPaymentsCents:payments,excludedOrDiscountedReceivablesCents:forecastUncollected,
     closingBalanceCents:balance,minimumBalanceCents:lowest,minimumBalanceOn:lowestOn,firstBelowBufferOn,
     fundingGapToBufferCents:Math.max(0,buffer-lowest),days},
   requiresReview:true,basis:"provided-records-only",
   warnings:[...(aged.overdueReceivableCents>0?["overdue receivables excluded from forecast inflows"]:[]),
     ...(firstBelowBufferOn!==null?["forecast falls below minimum liquidity buffer"]:[]),
     "opening balance must already include all settlements through as-of date",
     "forecast is not a verified bank balance"],
   excludes:["future unissued obligations","bank reconciliation","refunds and credit notes","pre-issue deposits","tax determination","payment execution"]};
}
