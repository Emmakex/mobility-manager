// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure, integer-cent capacity and profitability forecast for one owner-driven vehicle.
import {estimateTransportOperation,type TransportOperationInput} from "./transport-operation.ts";
import {MAX_CENTS} from "./finance.ts";
export type MonthlyTransportInput=Readonly<{
  operation:TransportOperationInput;
  plannedJobs:number;
  availableMinutes:number;
  nonBillableMinutes:number;
  monthlyOwnerTargetCents:number;
}>;
function whole(v:number,min:number,max:number,name:string){
  if(!Number.isSafeInteger(v)||v<min||v>max)throw new RangeError(name+" outside permitted integer range");
  return BigInt(v);
}
function up(n:bigint,d:bigint){return (n+d-1n)/d;}
function out(n:bigint){const v=Number(n);if(!Number.isSafeInteger(v))throw new RangeError("forecast overflow");return v;}
function threshold(fixed:bigint,contribution:bigint){
  if(fixed===0n)return 0;
  if(contribution<=0n)return null;
  return out(up(fixed,contribution));
}
export function forecastTransportMonth(x:MonthlyTransportInput){
  const job=estimateTransportOperation(x.operation);
  const available=whole(x.availableMinutes,1,44640,"availableMinutes");
  const nonBillable=whole(x.nonBillableMinutes,0,44640,"nonBillableMinutes");
  if(nonBillable>available)throw new RangeError("non-billable time exceeds availability");
  const productive=available-nonBillable, duration=BigInt(job.durationMinutes);
  const capacity=productive/duration;
  const jobs=whole(x.plannedJobs,0,44640,"plannedJobs");
  if(jobs>capacity)throw new RangeError("planned jobs exceed single-vehicle time capacity");
  const fixed=BigInt(x.operation.monthlyFixedCents);
  const target=whole(x.monthlyOwnerTargetCents,0,MAX_CENTS,"monthlyOwnerTargetCents");
  // Fixed costs are charged once for the whole month, not by multiplying per-job allocations.
  const cashVariable=BigInt(job.directCostCents)+BigInt(job.costs.maintenanceReserveCents);
  const depreciation=BigInt(job.costs.depreciationReserveCents);
  const owner=BigInt(job.costs.ownerTimeCents);
  const revenue=BigInt(job.proposedRevenueCents);
  const cashContribution=revenue-cashVariable;
  const replacementContribution=cashContribution-depreciation;
  const economicContribution=replacementContribution-owner;
  const cashSurplus=cashContribution*jobs-fixed;
  const ownerAvailable=replacementContribution*jobs-fixed;
  const economicProfit=ownerAvailable-owner*jobs;
  const cashBreakEven=threshold(fixed,cashContribution);
  const sustainableBreakEven=threshold(fixed,replacementContribution);
  const economicBreakEven=threshold(fixed,economicContribution);
  const ownerTargetJobs=threshold(fixed+target,replacementContribution);
  const canReach=(n:number|null)=>n!==null&&BigInt(n)<=capacity;
  const warnings:string[]=[];
  if(!canReach(cashBreakEven))warnings.push("cash budget break-even exceeds capacity or contribution is nonpositive");
  if(!canReach(economicBreakEven))warnings.push("economic break-even exceeds capacity or contribution is nonpositive");
  if(!canReach(ownerTargetJobs))warnings.push("owner income target exceeds capacity or contribution is nonpositive");
  if(BigInt(x.operation.monthlyProductiveMinutes)!==productive)warnings.push("per-job allocation assumption differs from monthly productive capacity");
  if(ownerAvailable<target)warnings.push("planned jobs do not cover owner income target after replacement reserve");
  if(economicProfit<0n)warnings.push("planned month has economic loss");
  return {currency:"EUR",taxBasis:"net-of-VAT",estimateOnly:true,
    capacity:{availableMinutes:out(available),nonBillableMinutes:out(nonBillable),productiveMinutes:out(productive),
      maximumJobs:out(capacity),plannedJobs:out(jobs),jobMinutesUsed:out(jobs*duration),unusedProductiveMinutes:out(productive-jobs*duration)},
    totals:{revenueCents:out(revenue*jobs),directAndMaintenanceCents:out(cashVariable*jobs),fixedCents:out(fixed),
      depreciationReserveCents:out(depreciation*jobs),ownerTimeValueCents:out(owner*jobs),cashBudgetSurplusCents:out(cashSurplus),
      availableForOwnerBeforeTaxCents:out(ownerAvailable),economicProfitCents:out(economicProfit),
      monthlyOwnerTargetCents:out(target),surplusAfterOwnerTargetCents:out(ownerAvailable-target)},
    breakEven:{cashBudgetJobs:cashBreakEven,replacementReserveJobs:sustainableBreakEven,economicJobs:economicBreakEven,ownerTargetJobs,
      cashBudgetReachable:canReach(cashBreakEven),replacementReserveReachable:canReach(sustainableBreakEven),
      economicReachable:canReach(economicBreakEven),ownerTargetReachable:canReach(ownerTargetJobs)},
    warnings,excludes:["income tax","VAT settlement","demand uncertainty","actual cash timing","route-specific scheduling","unmodeled expenses"]};
}
