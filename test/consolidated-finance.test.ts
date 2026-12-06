import test from "node:test";
import assert from "node:assert/strict";
import {consolidateFinance,type ConsolidationInput} from "../src/domain/consolidated-finance.ts";
const input:ConsolidationInput={from:"2026-12-01",through:"2026-12-31",
 operations:[
 {id:"OP-1",on:"2026-12-05",line:"transport",status:"recorded",netRevenueCents:500000,directCostCents:100000,warrantyReserveCents:0},
 {id:"VEN-1",on:"2026-12-05",line:"owned-sales",status:"recorded",netRevenueCents:950000,directCostCents:715000,warrantyReserveCents:40000},
 {id:"VEN-2",on:"2026-12-05",line:"brokerage",status:"recorded",netRevenueCents:60000,directCostCents:15000,warrantyReserveCents:0}],
 expenses:[{id:"EXP-1",on:"2026-12-05",line:"transport",status:"recorded",kind:"maintenance",costCents:42000},
 {id:"EXP-2",on:"2026-12-05",line:"shared",status:"recorded",kind:"overhead",costCents:50000}],
 sharedAllocationBps:{transport:6000,"owned-sales":3000,brokerage:1000}};
test("consolidates company revenue, direct costs, warranty and actual maintenance exactly once",()=>{
 const r=consolidateFinance(input);assert.equal(r.total.netRevenueCents,1510000);
 assert.equal(r.total.directCostCents,830000);assert.equal(r.total.directMarginCents,680000);
 assert.equal(r.total.estimatedOperatingResultCents,548000);
 assert.deepEqual(r.lines.map(l=>l.estimatedOperatingResultCents),[328000,180000,40000]);
 assert.equal(r.total.allocatedSharedCents,50000);assert.equal(r.total.complete,true);
});
test("shared allocation conserves every cent with stable remainder ordering",()=>{
 const r=consolidateFinance({...input,expenses:[{...input.expenses[1]!,costCents:1}],sharedAllocationBps:{transport:3334,"owned-sales":3333,brokerage:3333}});
 assert.deepEqual(r.lines.map(l=>l.allocatedSharedCents),[1,0,0]);assert.equal(r.total.allocatedSharedCents,1);
});
test("unknown amounts preserve known subtotal but do not claim a complete result",()=>{
 const r=consolidateFinance({...input,operations:[{...input.operations[0]!,netRevenueCents:null},...input.operations.slice(1)]});
 assert.equal(r.total.netRevenueCents,null);assert.equal(r.total.knownRevenueCents,1010000);
 assert.equal(r.total.estimatedOperatingResultCents,null);assert.equal(r.lines[1]?.estimatedOperatingResultCents,180000);
 const s=consolidateFinance({...input,expenses:[{...input.expenses[1]!,costCents:null}]});
 assert.equal(s.total.complete,false);assert.equal(s.total.estimatedOperatingResultCents,null);
});
test("excludes draft cancelled and outside-period entries",()=>{
 const r=consolidateFinance({...input,operations:[...input.operations,{...input.operations[0]!,id:"OP-2",status:"draft"},{...input.operations[0]!,id:"OP-3",on:"2026-11-30"}],expenses:[...input.expenses,{...input.expenses[0]!,id:"EXP-3",status:"cancelled"}]});
 assert.equal(r.excludedRecords,3);assert.equal(r.total.estimatedOperatingResultCents,548000);
});
test("rejects duplicate source IDs across streams and invalid allocation",()=>{
 assert.throws(()=>consolidateFinance({...input,expenses:[{...input.expenses[0]!,id:"OP-1"}]}),RangeError);
 assert.throws(()=>consolidateFinance({...input,sharedAllocationBps:{transport:5000,"owned-sales":3000,brokerage:1000}}),RangeError);
});
test("rejects malformed amounts and misplaced maintenance or transport warranty",()=>{
 assert.throws(()=>consolidateFinance({...input,operations:[{...input.operations[0]!,netRevenueCents:1.5}]}),RangeError);
 assert.throws(()=>consolidateFinance({...input,operations:[{...input.operations[0]!,warrantyReserveCents:1}]}),RangeError);
 assert.throws(()=>consolidateFinance({...input,expenses:[{...input.expenses[0]!,line:"owned-sales"}]}),RangeError);
 assert.throws(()=>consolidateFinance({...input,through:"2026-02-30"}),RangeError);
});
