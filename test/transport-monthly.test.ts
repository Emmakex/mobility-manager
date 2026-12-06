import test from "node:test";
import assert from "node:assert/strict";
import {forecastTransportMonth} from "../src/domain/transport-monthly.ts";
const operation={loadedMetres:60000,emptyMetres:40000,drivingMinutes:120,serviceMinutes:60,
  fuelMlPerKm:85,fuelPriceCentsPerLitre:160,maintenanceCentsPerKm:8,depreciationCentsPerKm:10,
  tollParkingCents:500,otherDirectCents:0,monthlyFixedCents:50000,monthlyProductiveMinutes:9600,
  ownerHourlyCents:1800,targetMarginBps:2000,proposedRevenueCents:12500};
const month={operation,plannedJobs:40,availableMinutes:10560,nonBillableMinutes:960,monthlyOwnerTargetCents:200000};
test("charges full monthly fixed costs once and separates owner income from economic profit",()=>{
  const r=forecastTransportMonth(month);
  assert.equal(r.capacity.maximumJobs,53);
  assert.equal(r.capacity.unusedProductiveMinutes,2400);
  assert.deepEqual(r.totals,{revenueCents:500000,directAndMaintenanceCents:106400,fixedCents:50000,
    depreciationReserveCents:40000,ownerTimeValueCents:216000,cashBudgetSurplusCents:343600,
    availableForOwnerBeforeTaxCents:303600,economicProfitCents:87600,monthlyOwnerTargetCents:200000,surplusAfterOwnerTargetCents:103600});
  assert.deepEqual(r.breakEven,{cashBudgetJobs:6,replacementReserveJobs:6,economicJobs:15,ownerTargetJobs:29,
    cashBudgetReachable:true,replacementReserveReachable:true,economicReachable:true,ownerTargetReachable:true});
});
test("no work still incurs the entire monthly fixed budget",()=>{
  const r=forecastTransportMonth({...month,plannedJobs:0});
  assert.equal(r.totals.revenueCents,0);assert.equal(r.totals.economicProfitCents,-50000);
  assert.equal(r.totals.availableForOwnerBeforeTaxCents,-50000);
});
test("loss-making jobs cannot cover overhead at any positive volume",()=>{
  const r=forecastTransportMonth({...month,operation:{...operation,proposedRevenueCents:1000}});
  assert.equal(r.breakEven.cashBudgetJobs,null);assert.equal(r.breakEven.economicJobs,null);
  assert.equal(r.breakEven.ownerTargetReachable,false);
  assert.ok(r.totals.economicProfitCents<0);
});
test("positive contribution may still be insufficient at full capacity",()=>{
  const r=forecastTransportMonth({...month,operation:{...operation,proposedRevenueCents:9500},monthlyOwnerTargetCents:900000});
  assert.ok(r.breakEven.ownerTargetJobs!==null&&r.breakEven.ownerTargetJobs>r.capacity.maximumJobs);
  assert.equal(r.breakEven.ownerTargetReachable,false);
});
test("rejects impossible capacity and malformed counts",()=>{
  for(const x of [{plannedJobs:54},{plannedJobs:1.5},{plannedJobs:-1},{availableMinutes:0},{nonBillableMinutes:10561},{monthlyOwnerTargetCents:-1}]){
    assert.throws(()=>forecastTransportMonth({...month,...x}),RangeError);
  }
});
test("zero productive time permits zero jobs only",()=>{
  const r=forecastTransportMonth({...month,plannedJobs:0,nonBillableMinutes:month.availableMinutes});
  assert.equal(r.capacity.maximumJobs,0);assert.equal(r.breakEven.economicReachable,false);
  assert.throws(()=>forecastTransportMonth({...month,nonBillableMinutes:month.availableMinutes}),RangeError);
});
