import test from "node:test";
import assert from "node:assert/strict";
import {summarizeMaintenance,type MaintenanceRecord,type MaintenancePeriod} from "../src/domain/fleet-maintenance.ts";
const period:MaintenancePeriod={vehicleId:"VEH-001",from:"2026-12-01",through:"2026-12-31",openingKm:150000,closingKm:154000,reserveCentsPerKm:8};
const oil:MaintenanceRecord={id:"MAN-001",vehicleId:period.vehicleId,on:"2026-12-05",odometerKm:150500,category:"preventive",status:"completed",costCents:18000,nextDueOn:"2027-12-05",nextDueKm:165500};
const repair:MaintenanceRecord={...oil,id:"MAN-002",on:"2026-12-20",odometerKm:153000,category:"repair",costCents:24000,nextDueOn:null,nextDueKm:null};
const planned:MaintenanceRecord={...oil,id:"MAN-003",on:"2026-12-30",odometerKm:154000,category:"tyres",status:"planned",costCents:30000,nextDueOn:null,nextDueKm:null};
test("distinguishes actual maintenance, planned expenses and accrued reserve",()=>{
 const r=summarizeMaintenance(period,[repair,planned,oil]);
 assert.equal(r.actualCompletedCostCents,42000);assert.equal(r.plannedKnownCostCents,30000);
 assert.equal(r.budget.accruedReserveCents,32000);assert.equal(r.budget.varianceCents,-10000);
 assert.equal(r.actualCostPerKmCents,11);
 assert.equal(r.knownCompletedByCategoryCents.preventive,18000);
 assert.equal(r.latestCompleted?.id,repair.id);assert.equal(r.counts.completed,2);
});
test("unknown completed cost does not become zero or a misleading variance",()=>{
 const r=summarizeMaintenance(period,[oil,{...repair,costCents:null},{...planned,costCents:null}]);
 assert.equal(r.knownCompletedCostCents,18000);assert.equal(r.actualCompletedCostCents,null);
 assert.equal(r.actualCostPerKmCents,null);assert.equal(r.budget.varianceCents,null);
 assert.equal(r.counts.completedUnknownCost,1);assert.equal(r.counts.plannedUnknownCost,1);
});
test("excludes cancelled, other vehicle and out of period records",()=>{
 const r=summarizeMaintenance(period,[oil,{...repair,status:"cancelled"},{...planned,vehicleId:"VEH-002"},{...oil,id:"MAN-004",on:"2026-11-30"}]);
 assert.equal(r.actualCompletedCostCents,18000);assert.equal(r.counts.cancelled,1);assert.equal(r.counts.planned,0);
});
test("zero distance supports stationary expense but no rate",()=>{
 const r=summarizeMaintenance({...period,closingKm:period.openingKm},[{...oil,odometerKm:period.openingKm}]);
 assert.equal(r.actualCompletedCostCents,18000);assert.equal(r.actualCostPerKmCents,null);assert.equal(r.budget.varianceCents,-18000);
});
test("rejects duplicated records and decreasing odometer evidence",()=>{
 assert.throws(()=>summarizeMaintenance(period,[oil,oil]),RangeError);
 assert.throws(()=>summarizeMaintenance(period,[oil,{...repair,odometerKm:150100}]),RangeError);
 assert.throws(()=>summarizeMaintenance(period,[{...oil,odometerKm:149999}]),RangeError);
});
test("rejects invalid date, cost, period and non-forward maintenance thresholds",()=>{
 for(const patch of [{costCents:-1},{costCents:1.5},{on:"2026-02-30"},{nextDueKm:150500},{nextDueOn:oil.on}]){
   assert.throws(()=>summarizeMaintenance(period,[{...oil,...patch}]),RangeError);
 }
 assert.throws(()=>summarizeMaintenance({...period,closingKm:149999},[]),RangeError);
 assert.throws(()=>summarizeMaintenance({...period,reserveCentsPerKm:NaN},[]),RangeError);
});
