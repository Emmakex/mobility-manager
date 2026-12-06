// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure planning estimates. Integer units, conservative cent rounding, no external effects.
import {MAX_CENTS,MAX_METRES,MAX_MINUTES} from "./finance.ts";
export type TransportOperationInput=Readonly<{
  loadedMetres:number; emptyMetres:number; drivingMinutes:number; serviceMinutes:number;
  fuelMlPerKm:number; fuelPriceCentsPerLitre:number;
  maintenanceCentsPerKm:number; depreciationCentsPerKm:number;
  tollParkingCents:number; otherDirectCents:number;
  monthlyFixedCents:number; monthlyProductiveMinutes:number;
  ownerHourlyCents:number; targetMarginBps:number;
  proposedRevenueCents:number;
}>;
function bounded(value:number,max:number,name:string,min=0){
  if(!Number.isSafeInteger(value)||value<min||value>max)throw new RangeError(name+" outside permitted integer range");
  return BigInt(value);
}
function up(n:bigint,d:bigint){return (n+d-1n)/d;}
function cents(n:bigint){const v=Number(n);if(!Number.isSafeInteger(v))throw new RangeError("amount overflow");return v;}
export function estimateTransportOperation(x:TransportOperationInput){
  const money=(v:number,n:string)=>bounded(v,MAX_CENTS,n);
  const loaded=bounded(x.loadedMetres,MAX_METRES,"loadedMetres");
  const empty=bounded(x.emptyMetres,MAX_METRES,"emptyMetres");
  const driving=bounded(x.drivingMinutes,MAX_MINUTES,"drivingMinutes");
  const service=bounded(x.serviceMinutes,MAX_MINUTES,"serviceMinutes");
  const metres=loaded+empty,minutes=driving+service;
  if(metres>BigInt(MAX_METRES)||minutes>BigInt(MAX_MINUTES)||minutes===0n)throw new RangeError("invalid operation totals");
  if(metres>0n&&driving===0n)throw new RangeError("travel requires driving time");
  const consumption=bounded(x.fuelMlPerKm,1000,"fuelMlPerKm");
  const fuelPrice=bounded(x.fuelPriceCentsPerLitre,10000,"fuelPriceCentsPerLitre");
  if(metres>0n&&(consumption===0n||fuelPrice===0n))throw new RangeError("positive travel fuel basis required");
  const fuel=up(metres*consumption*fuelPrice,1000000n);
  const maintenance=up(metres*bounded(x.maintenanceCentsPerKm,10000,"maintenanceCentsPerKm"),1000n);
  const depreciation=up(metres*bounded(x.depreciationCentsPerKm,10000,"depreciationCentsPerKm"),1000n);
  const tollParking=money(x.tollParkingCents,"tollParkingCents");
  const other=money(x.otherDirectCents,"otherDirectCents");
  const monthly=money(x.monthlyFixedCents,"monthlyFixedCents");
  const productive=bounded(x.monthlyProductiveMinutes,44640,"monthlyProductiveMinutes",1);
  const owner=up(minutes*money(x.ownerHourlyCents,"ownerHourlyCents"),60n);
  const fixed=up(monthly*minutes,productive);
  const target=bounded(x.targetMarginBps,9000,"targetMarginBps");
  const revenue=money(x.proposedRevenueCents,"proposedRevenueCents");
  const direct=fuel+tollParking+other;
  const cashBudget=direct+maintenance+fixed;
  const fullCost=cashBudget+depreciation+owner;
  if(fullCost===0n)throw new RangeError("positive full cost basis required");
  const suggested=up(fullCost*10000n,10000n-target);
  return {currency:"EUR",taxBasis:"net-of-VAT",estimateOnly:true,
    loadedMetres:cents(loaded),emptyMetres:cents(empty),totalMetres:cents(metres),durationMinutes:cents(minutes),
    costs:{fuelCents:cents(fuel),tollParkingCents:cents(tollParking),otherDirectCents:cents(other),
      maintenanceReserveCents:cents(maintenance),depreciationReserveCents:cents(depreciation),
      allocatedFixedCents:cents(fixed),ownerTimeCents:cents(owner)},
    directCostCents:cents(direct),cashBudgetCents:cents(cashBudget),fullEconomicCostCents:cents(fullCost),
    proposedRevenueCents:cents(revenue),cashBudgetSurplusCents:cents(revenue-cashBudget),
    economicProfitCents:cents(revenue-fullCost),breakEvenPriceCents:cents(fullCost),
    targetMarginBps:cents(target),suggestedPriceCents:cents(suggested),
    suggestedEconomicProfitCents:cents(suggested-fullCost),
    warnings:[...(minutes>productive?["operation exceeds monthly productive time assumption"]:[]),
      ...(revenue<fullCost?["proposed revenue below full economic cost"]:[]),
      ...(revenue<suggested?["proposed revenue below target price"]:[])],
    excludes:["income tax","VAT settlement","unmodeled expenses","actual cash timing"]};
}
