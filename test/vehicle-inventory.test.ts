import test from "node:test";
import assert from "node:assert/strict";
import {summarizeInventory,proposeStockTransition,type StockItem} from "../src/domain/vehicle-inventory.ts";
const own:StockItem={id:"STK-001",vehicleKey:"CAR-001",revision:0,enteredOn:"2026-11-01",lastEventOn:"2026-11-01",
 status:"listed",targetNetPriceCents:950000,buyerId:null,mode:"owned",purchaseCents:600000,investedDirectCents:100000};
const broker:StockItem={id:"STK-002",vehicleKey:"CAR-002",revision:0,enteredOn:"2026-12-01",lastEventOn:"2026-12-01",
 status:"listed",targetNetPriceCents:1200000,buyerId:null,mode:"brokerage",commissionBps:500,investedDirectCents:15000};
const report=(xs:readonly StockItem[])=>summarizeInventory(xs,"2026-12-06",1000000,30);
test("keeps owned stock capital and brokerage fee separate from third party vehicle price",()=>{
 const r=report([own,broker]);assert.equal(r.ownedCapitalCents,700000);
 assert.equal(r.brokerageIncurredCostCents,15000);assert.equal(r.capitalUsedCents,715000);
 assert.equal(r.capitalHeadroomCents,285000);assert.equal(r.ownedTargetSaleCents,950000);
 assert.equal(r.estimatedBrokerageFeeCents,60000);assert.deepEqual(r.agingStockIds,[own.id]);
});
test("withdrawn owned inventory still ties up capital, but is no longer an active target",()=>{
 const x=proposeStockTransition(own,{kind:"withdraw",on:"2026-12-06",expectedRevision:0});
 const r=report([x]);assert.equal(r.ownedCapitalCents,700000);assert.equal(r.ownedTargetSaleCents,0);
 assert.equal(r.counts.withdrawn,1);
});
test("reservation release and sale record require valid states and revisions",()=>{
 const held=proposeStockTransition(own,{kind:"reserve",buyerId:"CLI-001",on:"2026-12-06",expectedRevision:0});
 assert.equal(held.status,"reserved");assert.equal(held.revision,1);assert.equal(own.status,"listed");
 const released=proposeStockTransition(held,{kind:"release",on:"2026-12-06",expectedRevision:1});
 assert.equal(released.buyerId,null);assert.equal(released.status,"listed");
 const sold=proposeStockTransition(held,{kind:"record-sold",on:"2026-12-06",expectedRevision:1});
 assert.equal(report([sold]).capitalUsedCents,0);assert.equal(report([sold]).counts.sold,1);
 assert.throws(()=>proposeStockTransition(sold,{kind:"release",on:"2026-12-06",expectedRevision:2}));
 assert.throws(()=>proposeStockTransition(held,{kind:"record-sold",on:"2026-12-06",expectedRevision:0}));
});
test("rejects duplicated stock and overlapping unsold vehicle identities",()=>{
 assert.throws(()=>report([own,own]),RangeError);
 assert.throws(()=>report([own,{...broker,vehicleKey:own.vehicleKey}]),RangeError);
});
test("flags budget excess and rejects invalid capital or future records",()=>{
 const r=summarizeInventory([own,broker],"2026-12-06",700000,30);
 assert.equal(r.overCapitalLimit,true);assert.equal(r.capitalHeadroomCents,-15000);
 assert.throws(()=>report([{...own,lastEventOn:"2026-12-07"}]),RangeError);
 assert.throws(()=>summarizeInventory([],"2026-12-06",-1,30),RangeError);
});
test("rejects mode mixing, missing buyer and direct sale without reservation",()=>{
 const invalidMixedMode={...broker,purchaseCents:100};
 assert.throws(()=>report([invalidMixedMode]),RangeError);
 assert.throws(()=>report([{...own,status:"reserved"}]),RangeError);
 assert.throws(()=>proposeStockTransition(own,{kind:"record-sold",on:"2026-12-06",expectedRevision:0}));
 assert.throws(()=>proposeStockTransition(own,{kind:"reserve",buyerId:"CLI-001",on:"2026-10-31",expectedRevision:0}));
});
