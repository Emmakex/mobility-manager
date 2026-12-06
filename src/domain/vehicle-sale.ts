// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure proposed settlement and receivable summary, not an invoice, transfer or payment.
import {MAX_CENTS} from "./finance.ts";
import {proposeStockTransition,type StockItem} from "./vehicle-inventory.ts";
export type SaleInput=Readonly<{
 saleId:string;buyerId:string;stock:StockItem;expectedRevision:number;closedOn:string;
 vehicleNetPriceCents:number;additionalDirectCents:number;warrantyReserveCents:number;
 reviewedTaxCents:number;dueOn:string;asOf:string;
 receipts:readonly Readonly<{id:string;on:string;amountCents:number}>[];
}>;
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
 return t;
}
export function proposeVehicleSale(x:SaleInput){
 const saleId=id(x.saleId),buyerId=id(x.buyerId);
 const closed=day(x.closedOn),due=day(x.dueOn),today=day(x.asOf);
 if(closed>today||due<closed)throw new RangeError("invalid settlement dates");
 if(x.stock.status!=="reserved"||x.stock.buyerId!==buyerId)throw new Error("matching reserved buyer required");
 const sold=proposeStockTransition(x.stock,{kind:"record-sold",on:x.closedOn,expectedRevision:x.expectedRevision});
 const money=(v:number,n:string)=>integer(v,0,MAX_CENTS,n);
 const vehiclePrice=integer(x.vehicleNetPriceCents,1,MAX_CENTS,"vehicleNetPriceCents");
 const added=money(x.additionalDirectCents,"additionalDirectCents");
 const warranty=money(x.warrantyReserveCents,"warrantyReserveCents");
 const tax=money(x.reviewedTaxCents,"reviewedTaxCents");
 // Brokerage assumes only the commission is owed to us; third-party sale proceeds never enter this receivable.
 const revenue=x.stock.mode==="owned"?vehiclePrice:Number(BigInt(vehiclePrice)*BigInt(x.stock.commissionBps)/10000n);
 const purchase=x.stock.mode==="owned"?x.stock.purchaseCents:0;
 const incurred=purchase+x.stock.investedDirectCents+added;
 const contribution=revenue-incurred-warranty;
 const receivable=revenue+tax;
 if(!Array.isArray(x.receipts)||x.receipts.length>5000)throw new RangeError("invalid receipt snapshot");
 const records:SaleInput["receipts"]=x.receipts;
 let received=0;
 const seen=new Set<string>();
 for(const r of records){
   id(r.id);
   if(seen.has(r.id))throw new RangeError("duplicate receipt");
   seen.add(r.id);
   const on=day(r.on);
   if(on<closed||on>today)throw new RangeError("receipt outside settlement window");
   received+=integer(r.amountCents,1,MAX_CENTS,"receipt amount");
   if(received>receivable)throw new RangeError("overpayment requires separate reconciliation");
 }
 const pending=receivable-received;
 const paymentStatus=pending===0?"settled":today>due?"overdue":received>0?"partial":"pending";
 return {saleId,buyerId,stockId:x.stock.id,mode:x.stock.mode,closedOn:x.closedOn,asOf:x.asOf,
   status:"proposed" as const,currency:"EUR",taxBasis:"operator-normalized-net-of-VAT",requiresReview:true,
   vehicleNetPriceCents:vehiclePrice,companyRevenueCents:revenue,
   costs:{purchaseCents:purchase,previouslyIncurredDirectCents:x.stock.investedDirectCents,
     additionalDirectCents:added,warrantyReserveCents:warranty,totalDirectAndReserveCents:incurred+warranty},
   estimatedContributionCents:contribution,
   receivable:{reviewedTaxCents:tax,grossDueCents:receivable,recordedReceiptsCents:received,
     outstandingCents:pending,dueOn:x.dueOn,paymentStatus},
   proposedStock:sold,
   warnings:[...(contribution<0?["negative estimated contribution"]:[]),
     ...(paymentStatus==="overdue"?["recorded receivable overdue"]:[]),
     "tax amount supplied by operator; fiscal treatment unverified","no verified transfer or payment"],
   excludes:["indirect overhead","income tax","actual bank reconciliation","third-party proceeds custody","pre-close deposits","refunds","credit notes","legal title transfer"]};
}
