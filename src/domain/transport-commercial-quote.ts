// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure draft quote calculation, not an offer, booking, approval or invoice.
import {estimateTransportOperation,type TransportOperationInput} from "./transport-operation.ts";
import {MAX_CENTS} from "./finance.ts";
export type CommercialQuoteInput=Readonly<{
  operation:TransportOperationInput;
  listPriceCents:number;
  discountBps:number;
  minimumMarginBps:number;
  vatRateBps:number;
  issuedOn:string;
  validDays:number;
}>;
function whole(v:number,min:number,max:number,name:string){
  if(!Number.isSafeInteger(v)||v<min||v>max)throw new RangeError(name+" outside permitted integer range");
  return BigInt(v);
}
function up(n:bigint,d:bigint){return (n+d-1n)/d;}
function out(n:bigint){const v=Number(n);if(!Number.isSafeInteger(v))throw new RangeError("quote overflow");return v;}
function day(s:string){
  if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<"2000-01-01"||s>"2099-12-31")throw new RangeError("invalid issuedOn");
  const t=Date.parse(s+"T00:00:00.000Z");
  if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==s)throw new RangeError("invalid issuedOn");
  return t;
}
export function draftTransportQuote(x:CommercialQuoteInput){
  // The actual commercial net price below replaces the planning-only proposed revenue.
  const list=whole(x.listPriceCents,1,MAX_CENTS,"listPriceCents");
  const discount=whole(x.discountBps,0,10000,"discountBps");
  const minimum=whole(x.minimumMarginBps,0,9000,"minimumMarginBps");
  const vat=whole(x.vatRateBps,0,10000,"vatRateBps");
  const days=whole(x.validDays,1,90,"validDays");
  const validThrough=new Date(day(x.issuedOn)+out(days-1n)*86400000).toISOString().slice(0,10);
  // Round the discount to nearest cent, ties upwards; the amount payable never increases.
  const discountCents=(list*discount+5000n)/10000n;
  const net=list-discountCents;
  const operation=estimateTransportOperation({...x.operation,proposedRevenueCents:out(net)});
  const cost=BigInt(operation.fullEconomicCostCents);
  const target=BigInt(operation.targetMarginBps);
  if(minimum>target)throw new RangeError("minimum margin exceeds target margin");
  const floor=up(cost*10000n,10000n-minimum);
  const suggested=BigInt(operation.suggestedPriceCents);
  // Exact floor check, independent of rounded displayed percentages.
  const policy: "below-minimum"|"below-target"|"meets-target"=net<floor?"below-minimum":net<suggested?"below-target":"meets-target";
  const vatAmount=(net*vat+5000n)/10000n;
  // Maximum permitted whole basis-point discount for this specific list price.
  // Because discount rounds half-up, test against the rounded amount, not nominal percentage.
  let maxDiscount:number|null=null;
  if(list>=floor){
    let lo=0n,hi=10000n;
    while(lo<hi){
      const mid=(lo+hi+1n)/2n;
      if(list-(list*mid+5000n)/10000n>=floor)lo=mid;
      else hi=mid-1n;
    }
    maxDiscount=out(lo);
  }
  return {currency:"EUR",status:"draft" as const,estimateOnly:true,requiresReview:true,
    issuedOn:x.issuedOn,validThrough,validDays:out(days),
    amounts:{listPriceCents:out(list),discountCents:out(discountCents),discountBps:out(discount),
      netPriceCents:out(net),vatRateBps:out(vat),vatCents:out(vatAmount),grossPriceCents:out(net+vatAmount)},
    internal:{fullEconomicCostCents:out(cost),minimumPriceCents:out(floor),targetPriceCents:out(suggested),
      economicProfitCents:out(net-cost),minimumMarginBps:out(minimum),targetMarginBps:out(target),
      maximumDiscountBps:maxDiscount,pricingPolicy:policy,meetsMinimum:policy!=="below-minimum"},
    warnings:[...(policy==="below-minimum"?["below minimum price; do not approve as quoted"]:policy==="below-target"?["below target margin; review discount"]:[]),
      ...(operation.durationMinutes>x.operation.monthlyProductiveMinutes?["operation exceeds monthly productive time assumption"]:[]),
      "VAT rate supplied by operator; tax treatment not verified","draft only; no booking or customer acceptance"]};
}
