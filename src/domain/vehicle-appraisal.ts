// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure appraisal of explicitly reviewed, comparable asking-price scenarios. No market lookup or purchase.
import {evaluatePurchase,MAX_CENTS,type PurchaseInput} from "./finance.ts";
export type Comparable=Readonly<{id:string;askingPriceCents:number;adjustmentCents:number;observedOn:string}>;
export type AppraisalInput=Readonly<{
  asOf:string;maximumAgeDays:number;comparables:readonly Comparable[];
  saleDiscountBps:number;targetMarginBps:number;maximumCapitalCents:number;
  purchase:Omit<PurchaseInput,"expectedSaleCents">;
  storageCostPerDayCents:number;holdingDays:number;
}>;
function whole(v:number,min:number,max:number,name:string){
  if(!Number.isSafeInteger(v)||v<min||v>max)throw new RangeError(name+" outside permitted range");
  return BigInt(v);
}
function day(s:string){
  if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<"2000-01-01"||s>"2099-12-31")throw new RangeError("invalid date");
  const t=Date.parse(s+"T00:00:00Z");
  if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==s)throw new RangeError("invalid date");
  return t/86400000;
}
function down(n:bigint,d:bigint){return n/d;}
function num(n:bigint){const v=Number(n);if(!Number.isSafeInteger(v))throw new RangeError("overflow");return v;}
export function appraiseVehicle(x:AppraisalInput){
  const asOf=day(x.asOf),age=Number(whole(x.maximumAgeDays,1,365,"maximumAgeDays"));
  const discount=whole(x.saleDiscountBps,0,9000,"saleDiscountBps");
  const margin=whole(x.targetMarginBps,0,9000,"targetMarginBps");
  const capital=whole(x.maximumCapitalCents,1,MAX_CENTS,"maximumCapitalCents");
  const holding=whole(x.storageCostPerDayCents,0,MAX_CENTS,"storageCostPerDayCents")*whole(x.holdingDays,0,730,"holdingDays");
  if(!Array.isArray(x.comparables)||x.comparables.length<3||x.comparables.length>100)throw new RangeError("3 to 100 comparable records required");
  const records:readonly Comparable[]=x.comparables;
  const seen=new Set<string>(),values:bigint[]=[];
  for(const r of records){
    if(typeof r.id!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(r.id)||seen.has(r.id))throw new RangeError("invalid or duplicate comparable");
    seen.add(r.id);
    const observed=day(r.observedOn);
    if(observed>asOf||asOf-observed>age)throw new RangeError("comparable outside observation window");
    const adjusted=whole(r.askingPriceCents,1,MAX_CENTS,"askingPriceCents")+whole(r.adjustmentCents,-MAX_CENTS,MAX_CENTS,"adjustmentCents");
    if(adjusted<=0n||adjusted>BigInt(MAX_CENTS))throw new RangeError("invalid adjusted asking price");
    values.push(adjusted);
  }
  values.sort((a,b)=>a<b?-1:a>b?1:0);
  const median=values.length%2===1?values[Math.floor(values.length/2)]!:(values[values.length/2-1]!+values[values.length/2]!)/2n;
  const prices=[values[0]!,median,values[values.length-1]!].map(v=>down(v*(10000n-discount),10000n));
  const baseline=evaluatePurchase({...x.purchase,expectedSaleCents:num(prices[1]!)});
  const purchase=BigInt(x.purchase.purchaseCents);
  const other=BigInt(baseline.totalCostCents)-purchase+holding;
  const cost=purchase+other;
  const maxByMargin=down(prices[1]!*(10000n-margin),10000n)-other;
  const maxByCapital=capital-other;
  const ceiling=maxByMargin<maxByCapital?maxByMargin:maxByCapital;
  const lowCeiling=down(prices[0]!*(10000n-margin),10000n)-other;
  const conservative=lowCeiling<maxByCapital?lowCeiling:maxByCapital;
  const scenario=(v:bigint)=>({expectedNetSaleCents:num(v),economicContributionCents:num(v-cost),
    meetsTarget:v>0n&&(v-cost)*10000n>=v*margin});
  return {currency:"EUR",taxBasis:"operator-normalized-net-of-VAT",estimateOnly:true,requiresReview:true,
    asOf:x.asOf,comparableCount:values.length,saleDiscountBps:num(discount),targetMarginBps:num(margin),
    cost:{purchaseCents:num(purchase),otherAndHoldingCents:num(other),holdingCents:num(holding),totalCents:num(cost)},
    scenarios:{low:scenario(prices[0]!),central:scenario(prices[1]!),high:scenario(prices[2]!)},
    maximumCapitalCents:num(capital),capitalHeadroomCents:num(capital-cost),
    maximumPurchaseCents:ceiling<0n?null:num(ceiling),conservativeMaximumPurchaseCents:conservative<0n?null:num(conservative),
    meetsCentralAndCapital:ceiling>=0n&&purchase<=ceiling,
    meetsConservativeAndCapital:conservative>=0n&&purchase<=conservative,
    warnings:[...(cost>capital?["capital limit exceeded"]:[]),...(ceiling<0n||purchase>ceiling?["central scenario below target or over budget"]:[]),
      ...(conservative<0n||purchase>conservative?["low scenario does not meet target and capital policy"]:[]),
      "asking prices are not completed sales","comparability and tax basis must be reviewed"],
    excludes:["market data retrieval","verified mechanical condition","actual tax regime","income tax","unmodeled expenses","purchase authorization"]};
}
