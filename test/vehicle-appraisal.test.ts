import test from "node:test";
import assert from "node:assert/strict";
import {appraiseVehicle,type AppraisalInput} from "../src/domain/vehicle-appraisal.ts";
const input:AppraisalInput={asOf:"2026-12-06",maximumAgeDays:30,
 comparables:[{id:"CMP-1",askingPriceCents:900000,adjustmentCents:0,observedOn:"2026-12-01"},
 {id:"CMP-2",askingPriceCents:1050000,adjustmentCents:-50000,observedOn:"2026-12-02"},
 {id:"CMP-3",askingPriceCents:1100000,adjustmentCents:0,observedOn:"2026-12-03"}],
 saleDiscountBps:500,targetMarginBps:1500,maximumCapitalCents:1000000,
 purchase:{purchaseCents:600000,reconditioningCents:60000,paperworkCents:35000,advertisingCents:15000,warrantyReserveCents:40000,otherCents:0},
 storageCostPerDayCents:500,holdingDays:30};
test("comparable median, discounts, holding cost and exact purchase ceiling",()=>{
 const r=appraiseVehicle(input);
 assert.equal(r.cost.totalCents,765000);assert.equal(r.cost.holdingCents,15000);
 assert.deepEqual(r.scenarios.central,{expectedNetSaleCents:950000,economicContributionCents:185000,meetsTarget:true});
 assert.equal(r.scenarios.low.expectedNetSaleCents,855000);
 assert.equal(r.maximumPurchaseCents,642500);assert.equal(r.conservativeMaximumPurchaseCents,561750);
 assert.equal(r.meetsCentralAndCapital,true);assert.equal(r.meetsConservativeAndCapital,false);
});
test("capital can constrain purchase more than margin",()=>{
 const r=appraiseVehicle({...input,maximumCapitalCents:750000});
 assert.equal(r.maximumPurchaseCents,585000);assert.equal(r.capitalHeadroomCents,-15000);
 assert.equal(r.meetsCentralAndCapital,false);
});
test("returns null ceiling when even zero purchase cannot satisfy policy",()=>{
 const r=appraiseVehicle({...input,maximumCapitalCents:100000});
 assert.equal(r.maximumPurchaseCents,null);assert.equal(r.meetsCentralAndCapital,false);
});
test("even median is conservative and independent of ordering",()=>{
 const c={id:"CMP-4",askingPriceCents:950001,adjustmentCents:0,observedOn:"2026-12-04"};
 const a=appraiseVehicle({...input,comparables:[...input.comparables,c]});
 const b=appraiseVehicle({...input,comparables:[c,...input.comparables].reverse()});
 assert.equal(a.scenarios.central.expectedNetSaleCents,926250);assert.deepEqual(a,b);
});
test("rejects stale, future, duplicate or invalid comparable prices",()=>{
 for(const patch of [{observedOn:"2026-10-01"},{observedOn:"2026-12-07"},{id:"CMP-2"},{askingPriceCents:0},{adjustmentCents:-900000}]){
   assert.throws(()=>appraiseVehicle({...input,comparables:[{...input.comparables[0]!,...patch},...input.comparables.slice(1)]}),RangeError);
 }
 assert.throws(()=>appraiseVehicle({...input,comparables:input.comparables.slice(0,2)}),RangeError);
});
test("rejects invalid scenario parameters and cost inputs",()=>{
 for(const p of [{targetMarginBps:10000},{saleDiscountBps:-1},{holdingDays:731},{maximumCapitalCents:0},{asOf:"2026-02-30"}]){
   assert.throws(()=>appraiseVehicle({...input,...p}),RangeError);
 }
 assert.throws(()=>appraiseVehicle({...input,purchase:{...input.purchase,reconditioningCents:-1}}),RangeError);
});
