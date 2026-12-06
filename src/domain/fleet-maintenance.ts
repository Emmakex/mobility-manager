// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure history and budget reconciliation; no invoice, payment, odometer or schedule writes.
import {MAX_CENTS} from "./finance.ts";
export type MaintenanceRecord=Readonly<{
  id:string;vehicleId:string;on:string;odometerKm:number;
  category:"preventive"|"repair"|"tyres"|"inspection"|"other";
  status:"planned"|"completed"|"cancelled";costCents:number|null;
  nextDueOn:string|null;nextDueKm:number|null;
}>;
export type MaintenancePeriod=Readonly<{
  vehicleId:string;from:string;through:string;openingKm:number;closingKm:number;
  reserveCentsPerKm:number;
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
  return s;
}
const categories=["preventive","repair","tyres","inspection","other"] as const;
export function summarizeMaintenance(period:MaintenancePeriod,history:readonly MaintenanceRecord[]){
  id(period.vehicleId);
  const from=day(period.from),through=day(period.through);
  if(from>through)throw new RangeError("invalid period");
  const opening=integer(period.openingKm,0,10000000,"openingKm"),closing=integer(period.closingKm,opening,10000000,"closingKm");
  const reserveRate=integer(period.reserveCentsPerKm,0,10000,"reserveCentsPerKm");
  if(!Array.isArray(history)||history.length>5000)throw new RangeError("invalid history snapshot");
  const seen=new Set<string>(),completed:MaintenanceRecord[]=[];
  let planned=0,cancelled=0,unknownCost=0;
  let actual=0,plannedKnown=0,plannedUnknown=0;
  const byCategory:Record<MaintenanceRecord["category"],number>={preventive:0,repair:0,tyres:0,inspection:0,other:0};
  const records:readonly MaintenanceRecord[]=history;
  for(const r of records){
    id(r.id);id(r.vehicleId);
    if(seen.has(r.id))throw new RangeError("duplicate maintenance identifier");
    seen.add(r.id);
    day(r.on);integer(r.odometerKm,0,10000000,"odometerKm");
    if(!categories.includes(r.category)||!["planned","completed","cancelled"].includes(r.status))throw new RangeError("invalid maintenance record");
    if(r.costCents!==null)integer(r.costCents,0,MAX_CENTS,"costCents");
    if(r.nextDueOn!==null&&day(r.nextDueOn)<=r.on)throw new RangeError("next date must follow maintenance date");
    if(r.nextDueKm!==null)integer(r.nextDueKm,r.odometerKm+1,10000000,"nextDueKm");
    if(r.vehicleId!==period.vehicleId||r.on<from||r.on>through)continue;
    if(r.status==="cancelled"){cancelled++;continue;}
    if(r.status==="planned"){
      planned++;
      if(r.costCents===null)plannedUnknown++;else plannedKnown+=r.costCents;
      continue;
    }
    integer(r.odometerKm,opening,closing,"completed odometer outside period");
    completed.push(r);
    if(r.costCents===null)unknownCost++;
    else {actual+=r.costCents;byCategory[r.category]+=r.costCents;}
  }
  completed.sort((a,b)=>a.on.localeCompare(b.on)||a.odometerKm-b.odometerKm||a.id.localeCompare(b.id));
  for(let i=1;i<completed.length;i++){
    if(completed[i]!.odometerKm<completed[i-1]!.odometerKm)throw new RangeError("decreasing completed odometer");
  }
  const km=closing-opening,reserve=km*reserveRate;
  const completeCosts=unknownCost===0;
  const actualPerKm=completeCosts&&km>0?Number((2n*BigInt(actual)+BigInt(km))/(2n*BigInt(km))):null;
  return {vehicleId:period.vehicleId,currency:"EUR",taxBasis:"net-of-VAT",from,through,
    openingKm:opening,closingKm:closing,distanceKm:km,
    counts:{completed:completed.length,planned,cancelled,completedUnknownCost:unknownCost,plannedUnknownCost:plannedUnknown},
    knownCompletedCostCents:actual,actualCompletedCostCents:completeCosts?actual:null,knownCompletedByCategoryCents:byCategory,
    plannedKnownCostCents:plannedKnown,actualCostPerKmCents:actualPerKm,
    budget:{reserveCentsPerKm:reserveRate,accruedReserveCents:reserve,
      varianceCents:completeCosts?reserve-actual:null},
    latestCompleted:completed.length?{id:completed[completed.length-1]!.id,on:completed[completed.length-1]!.on,odometerKm:completed[completed.length-1]!.odometerKm}:null,
    warnings:[...(unknownCost?["completed maintenance cost incomplete"]:[]),...(plannedUnknown?["planned maintenance cost incomplete"]:[]),
      ...(km===0?["zero distance; cost per km undefined"]:[]),
      ...(completeCosts&&actual>reserve?["recorded maintenance exceeds period reserve"]:[])],
    basis:"provided-records-only",requiresReview:true,
    excludes:["payments and invoices","depreciation","fuel","unrecorded interventions","automatic maintenance schedule updates"]};
}
