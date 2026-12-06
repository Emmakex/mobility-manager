// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Isolated illustrative scenarios, not actual results or a combined financial statement.
import {forecastTransportMonth} from "../domain/transport-monthly.ts";
import {forecastTreasury} from "../domain/treasury.ts";
import {consolidateFinance} from "../domain/consolidated-finance.ts";
export function executiveScenarios(){
 const transport=forecastTransportMonth({
   operation:{loadedMetres:60000,emptyMetres:40000,drivingMinutes:120,serviceMinutes:60,fuelMlPerKm:85,
     fuelPriceCentsPerLitre:160,maintenanceCentsPerKm:8,depreciationCentsPerKm:10,tollParkingCents:500,
     otherDirectCents:0,monthlyFixedCents:50000,monthlyProductiveMinutes:9600,ownerHourlyCents:1800,
     targetMarginBps:2000,proposedRevenueCents:12500},
   plannedJobs:40,availableMinutes:10560,nonBillableMinutes:960,monthlyOwnerTargetCents:200000});
 const finance=consolidateFinance({from:"2026-11-01",through:"2026-11-30",operations:[
   {id:"DEMO-T",on:"2026-11-20",line:"transport",status:"recorded",netRevenueCents:500000,directCostCents:100000,warrantyReserveCents:0},
   {id:"DEMO-V",on:"2026-11-22",line:"owned-sales",status:"recorded",netRevenueCents:950000,directCostCents:700000,warrantyReserveCents:40000},
   {id:"DEMO-B",on:"2026-11-25",line:"brokerage",status:"recorded",netRevenueCents:60000,directCostCents:30000,warrantyReserveCents:0}
 ],expenses:[
   {id:"DEMO-M",on:"2026-11-27",line:"transport",status:"recorded",costCents:42000,kind:"maintenance"},
   {id:"DEMO-E",on:"2026-11-28",line:"shared",status:"recorded",costCents:50000,kind:"overhead"}
 ],sharedAllocationBps:{transport:6000,"owned-sales":3000,brokerage:1000}});
 const treasury=forecastTreasury({asOf:"2026-12-06",through:"2026-12-13",openingBalanceCents:100000,minimumBufferCents:50000,expectedCollectionBps:8000,obligations:[
   {id:"DEMO-C1",line:"transport",direction:"in",issuedOn:"2026-12-01",dueOn:"2026-12-04",grossCents:30000,status:"recorded",settlements:[]},
   {id:"DEMO-C2",line:"transport",direction:"in",issuedOn:"2026-12-02",dueOn:"2026-12-10",grossCents:100000,status:"recorded",settlements:[]},
   {id:"DEMO-P1",line:"shared",direction:"out",issuedOn:"2026-12-03",dueOn:"2026-12-08",grossCents:80000,status:"recorded",settlements:[]}
 ]});
 return {source:"independent-synthetic-scenarios" as const,transport,finance,treasury};
}
