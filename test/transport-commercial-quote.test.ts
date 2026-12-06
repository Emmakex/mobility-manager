import test from "node:test";
import assert from "node:assert/strict";
import {draftTransportQuote} from "../src/domain/transport-commercial-quote.ts";
const operation={loadedMetres:60000,emptyMetres:40000,drivingMinutes:120,serviceMinutes:60,
  fuelMlPerKm:85,fuelPriceCentsPerLitre:160,maintenanceCentsPerKm:8,depreciationCentsPerKm:10,
  tollParkingCents:500,otherDirectCents:0,monthlyFixedCents:50000,monthlyProductiveMinutes:9600,
  ownerHourlyCents:1800,targetMarginBps:2000,proposedRevenueCents:0};
const input={operation,listPriceCents:15000,discountBps:1000,minimumMarginBps:1000,vatRateBps:2100,issuedOn:"2026-12-06",validDays:15};
test("draft computes discounted net price, illustrative VAT and inclusive validity",()=>{
  const r=draftTransportQuote(input);
  assert.equal(r.status,"draft");assert.equal(r.requiresReview,true);
  assert.equal(r.validThrough,"2026-12-20");
  assert.deepEqual(r.amounts,{listPriceCents:15000,discountCents:1500,discountBps:1000,netPriceCents:13500,vatRateBps:2100,vatCents:2835,grossPriceCents:16335});
  assert.equal(r.internal.fullEconomicCostCents,9998);assert.equal(r.internal.minimumPriceCents,11109);
  assert.equal(r.internal.targetPriceCents,12498);assert.equal(r.internal.economicProfitCents,3502);
  assert.equal(r.internal.pricingPolicy,"meets-target");
});
test("discount maximum respects exact rounded minimum price",()=>{
  const r=draftTransportQuote(input);
  assert.equal(r.internal.maximumDiscountBps,2594);
  const allowed=draftTransportQuote({...input,discountBps:2594});
  const denied=draftTransportQuote({...input,discountBps:2595});
  assert.equal(allowed.amounts.netPriceCents,11109);
  assert.equal(allowed.internal.meetsMinimum,true);assert.equal(denied.internal.meetsMinimum,false);
});
test("below target and below minimum remain distinct",()=>{
  assert.equal(draftTransportQuote({...input,discountBps:2000}).internal.pricingPolicy,"below-target");
  assert.equal(draftTransportQuote({...input,discountBps:4000}).internal.pricingPolicy,"below-minimum");
  const r=draftTransportQuote({...input,listPriceCents:9000,discountBps:0});
  assert.equal(r.internal.maximumDiscountBps,null);
  assert.equal(r.internal.meetsMinimum,false);
});
test("full discount preserves zero price and flags loss",()=>{
  const r=draftTransportQuote({...input,discountBps:10000});
  assert.equal(r.amounts.grossPriceCents,0);assert.equal(r.internal.economicProfitCents,-9998);
  assert.equal(r.internal.meetsMinimum,false);
});
test("validity is deterministic through month and leap-day boundaries",()=>{
  assert.equal(draftTransportQuote({...input,issuedOn:"2028-02-28",validDays:2}).validThrough,"2028-02-29");
  assert.equal(draftTransportQuote({...input,issuedOn:"2026-12-31",validDays:2}).validThrough,"2027-01-01");
  assert.equal(draftTransportQuote({...input,validDays:1}).validThrough,input.issuedOn);
});
test("rejects malformed dates, prices, margins, VAT inputs and validity",()=>{
  for(const x of [{issuedOn:"2026-02-30"},{issuedOn:"2026-12-06T00:00:00Z"},{validDays:0},{validDays:91},
    {listPriceCents:0},{discountBps:10001},{minimumMarginBps:2001},{vatRateBps:-1},{vatRateBps:1.5}]){
    assert.throws(()=>draftTransportQuote({...input,...x}),RangeError);
  }
});
