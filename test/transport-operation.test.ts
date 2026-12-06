import test from "node:test";
import assert from "node:assert/strict";
import {estimateTransportOperation} from "../src/domain/transport-operation.ts";
const trip={loadedMetres:60000,emptyMetres:40000,drivingMinutes:120,serviceMinutes:60,
  fuelMlPerKm:85,fuelPriceCentsPerLitre:160,maintenanceCentsPerKm:8,depreciationCentsPerKm:10,
  tollParkingCents:500,otherDirectCents:0,monthlyFixedCents:50000,monthlyProductiveMinutes:9600,
  ownerHourlyCents:1800,targetMarginBps:2000,proposedRevenueCents:12500};
test("includes empty travel, waiting time, reserves and owner work",()=>{
  const r=estimateTransportOperation(trip);
  assert.equal(r.totalMetres,100000);assert.equal(r.durationMinutes,180);
  assert.deepEqual(r.costs,{fuelCents:1360,tollParkingCents:500,otherDirectCents:0,maintenanceReserveCents:800,depreciationReserveCents:1000,allocatedFixedCents:938,ownerTimeCents:5400});
  assert.equal(r.cashBudgetCents,3598);assert.equal(r.fullEconomicCostCents,9998);
  assert.equal(r.breakEvenPriceCents,9998);assert.equal(r.suggestedPriceCents,12498);
  assert.equal(r.economicProfitCents,2502);assert.equal(r.cashBudgetSurplusCents,8902);
  assert.deepEqual(r.warnings,[]);
});
test("cash surplus is not economic profit",()=>{
  const r=estimateTransportOperation({...trip,proposedRevenueCents:7000});
  assert.equal(r.cashBudgetSurplusCents,3402);assert.equal(r.economicProfitCents,-2998);
  assert.equal(r.warnings.length,2);
});
test("rounds cost upwards and reaches target margin on price",()=>{
  const r=estimateTransportOperation({...trip,loadedMetres:1,emptyMetres:0,drivingMinutes:1,serviceMinutes:0});
  assert.equal(r.costs.fuelCents,1);assert.equal(r.costs.depreciationReserveCents,1);
  assert.ok(r.suggestedEconomicProfitCents*10000>=r.suggestedPriceCents*r.targetMarginBps);
});
test("rejects malformed or contradictory inputs",()=>{
  for(const x of [{emptyMetres:-1},{ownerHourlyCents:1.5},{monthlyProductiveMinutes:0},{targetMarginBps:10000},{fuelPriceCentsPerLitre:0},{drivingMinutes:0},{serviceMinutes:NaN},{loadedMetres:10000000},{proposedRevenueCents:Infinity}]){
    assert.throws(()=>estimateTransportOperation({...trip,...x}),RangeError);
  }
});
test("stationary labor is possible with a positive time cost",()=>{
  const r=estimateTransportOperation({...trip,loadedMetres:0,emptyMetres:0,drivingMinutes:0,fuelMlPerKm:0,fuelPriceCentsPerLitre:0});
  assert.equal(r.costs.fuelCents,0);assert.equal(r.costs.ownerTimeCents,1800);
});
