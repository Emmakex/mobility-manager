import test from "node:test";
import assert from "node:assert/strict";
import {proposeAcceptedJob,proposeJobTransition,summarizeCompletedJob} from "../src/domain/transport-job.ts";
const operation={loadedMetres:60000,emptyMetres:40000,drivingMinutes:120,serviceMinutes:60,fuelMlPerKm:85,
 fuelPriceCentsPerLitre:160,maintenanceCentsPerKm:8,depreciationCentsPerKm:10,tollParkingCents:500,otherDirectCents:0,
 monthlyFixedCents:50000,monthlyProductiveMinutes:9600,ownerHourlyCents:1800,targetMarginBps:2000,proposedRevenueCents:0};
const quote={operation,listPriceCents:15000,discountBps:1000,minimumMarginBps:1000,vatRateBps:2100,issuedOn:"2026-12-06",validDays:15};
const input={id:"OP-001",clientId:"CLI-001",quoteId:"PRE-001",quote,acceptedOn:"2026-12-10"};
const accepted=()=>proposeAcceptedJob(input);
const scheduled=()=>proposeJobTransition(accepted(),{kind:"schedule",expectedRevision:0,on:"2026-12-10",serviceOn:"2026-12-12",vehicleId:"VEH-001"});
const started=()=>proposeJobTransition(scheduled(),{kind:"start",expectedRevision:1,on:"2026-12-12"});
const actual={revenueCents:13500,fuelCents:1700,tollParkingCents:500,otherDirectCents:300,totalMetres:110000,durationMinutes:200};
const completed=()=>proposeJobTransition(started(),{kind:"complete",expectedRevision:2,on:"2026-12-12",actual});
test("proposes operation from reviewed-price eligible quote and preserves plan",()=>{
 const a=accepted();assert.equal(a.status,"accepted");assert.equal(a.plannedRevenueCents,13500);
 assert.equal(a.plannedMetres,100000);assert.equal(a.plannedMinutes,180);
 assert.equal(a.revision,0);assert.equal(a.actual,null);assert.ok(Object.isFrozen(a));
});
test("rejects expired, premature or below-minimum quote and malformed identifiers",()=>{
 for(const x of [{acceptedOn:"2026-12-21"},{acceptedOn:"2026-12-05"},{acceptedOn:"2026-02-30"},{id:"=formula"},{quote:{...quote,discountBps:5000}}]){
   assert.throws(()=>proposeAcceptedJob({...input,...x}));
 }
});
test("schedule, start and complete advance exact revisions and preserve original",()=>{
 const a=accepted(),s=proposeJobTransition(a,{kind:"schedule",expectedRevision:0,on:"2026-12-10",serviceOn:"2026-12-12",vehicleId:"VEH-001"});
 assert.equal(a.status,"accepted");assert.equal(s.revision,1);assert.equal(s.vehicleId,"VEH-001");
 const r=completed();assert.equal(r.revision,3);assert.equal(r.status,"completed");assert.ok(Object.isFrozen(r.actual));
 const summary=summarizeCompletedJob(r);
 assert.equal(summary.directCostCents,2500);assert.equal(summary.marginCents,11000);
 assert.equal(summary.distanceVarianceMetres,10000);assert.equal(summary.durationVarianceMinutes,20);
 assert.equal(summary.revenueVarianceCents,0);assert.equal(summary.paymentStatus,"not-tracked");
});
test("rejects stale transitions, out of order dates and invalid state jumps",()=>{
 assert.throws(()=>proposeJobTransition(scheduled(),{kind:"start",expectedRevision:0,on:"2026-12-12"}));
 assert.throws(()=>proposeJobTransition(scheduled(),{kind:"start",expectedRevision:1,on:"2026-12-11"}));
 assert.throws(()=>proposeJobTransition(accepted(),{kind:"complete",expectedRevision:0,on:"2026-12-12",actual}));
 assert.throws(()=>proposeJobTransition(completed(),{kind:"cancel",expectedRevision:3,on:"2026-12-13",reason:"fixture"}));
 assert.throws(()=>proposeJobTransition(started(),{kind:"cancel",expectedRevision:2,on:"2026-12-13",reason:"fixture"}));
});
test("cancellation is terminal before starting, not realized income",()=>{
 const r=proposeJobTransition(scheduled(),{kind:"cancel",expectedRevision:1,on:"2026-12-11",reason:"Cliente cancela"});
 assert.equal(r.status,"cancelled");assert.equal(r.actual,null);
 assert.throws(()=>summarizeCompletedJob(r));
 assert.throws(()=>proposeJobTransition(r,{kind:"schedule",expectedRevision:2,on:"2026-12-12",serviceOn:"2026-12-14",vehicleId:"VEH-001"}));
});
test("requires complete bounded actuals and does not invent full economic profit",()=>{
 for(const patch of [{durationMinutes:0},{totalMetres:-1},{fuelCents:NaN},{revenueCents:2.5}]){
   assert.throws(()=>proposeJobTransition(started(),{kind:"complete",expectedRevision:2,on:"2026-12-12",actual:{...actual,...patch}}));
 }
 assert.throws(()=>summarizeCompletedJob(started()));
 const r=summarizeCompletedJob(completed());assert.ok(r.excludes.includes("owner remuneration"));
 assert.equal(r.basis,"recorded-direct-margin");
});
