import test from "node:test";
import assert from "node:assert/strict";
import {proposeVehicleSale,type SaleInput} from "../src/domain/vehicle-sale.ts";
import type {StockItem} from "../src/domain/vehicle-inventory.ts";
const owned:StockItem={id:"STK-001",vehicleKey:"CAR-001",revision:2,enteredOn:"2026-11-01",lastEventOn:"2026-12-01",
 status:"reserved",targetNetPriceCents:950000,buyerId:"CLI-001",mode:"owned",purchaseCents:600000,investedDirectCents:100000};
const broker:StockItem={id:"STK-002",vehicleKey:"CAR-002",revision:2,enteredOn:"2026-11-01",lastEventOn:"2026-12-01",
 status:"reserved",targetNetPriceCents:1200000,buyerId:"CLI-001",mode:"brokerage",commissionBps:500,investedDirectCents:15000};
const input:SaleInput={saleId:"VEN-001",buyerId:"CLI-001",stock:owned,expectedRevision:2,closedOn:"2026-12-02",
 vehicleNetPriceCents:950000,additionalDirectCents:15000,warrantyReserveCents:40000,reviewedTaxCents:0,
 dueOn:"2026-12-15",asOf:"2026-12-06",receipts:[{id:"REC-001",on:"2026-12-03",amountCents:200000}]};
test("owned sale separates accrued contribution and recorded outstanding collection",()=>{
 const r=proposeVehicleSale(input);assert.equal(r.companyRevenueCents,950000);
 assert.equal(r.costs.totalDirectAndReserveCents,755000);assert.equal(r.estimatedContributionCents,195000);
 assert.equal(r.receivable.outstandingCents,750000);assert.equal(r.receivable.paymentStatus,"partial");
 assert.equal(r.proposedStock.status,"sold");assert.equal(r.proposedStock.revision,3);assert.equal(owned.status,"reserved");
 assert.equal(r.status,"proposed");
});
test("brokerage records only commission, not third-party vehicle proceeds",()=>{
 const r=proposeVehicleSale({...input,stock:broker,vehicleNetPriceCents:1200000,additionalDirectCents:0,
 warrantyReserveCents:0,reviewedTaxCents:12600,receipts:[]});
 assert.equal(r.companyRevenueCents,60000);assert.equal(r.costs.purchaseCents,0);
 assert.equal(r.estimatedContributionCents,45000);assert.equal(r.receivable.grossDueCents,72600);
 assert.equal(r.receivable.outstandingCents,72600);assert.equal(r.receivable.paymentStatus,"pending");
});
test("full receipt, overdue partial and inclusive due date",()=>{
 assert.equal(proposeVehicleSale({...input,receipts:[{id:"REC-1",on:"2026-12-03",amountCents:950000}]}).receivable.paymentStatus,"settled");
 assert.equal(proposeVehicleSale({...input,asOf:"2026-12-16"}).receivable.paymentStatus,"overdue");
 assert.equal(proposeVehicleSale({...input,asOf:input.dueOn}).receivable.paymentStatus,"partial");
});
test("rejects mismatched buyer, stale revision, nonreserved stock",()=>{
 assert.throws(()=>proposeVehicleSale({...input,buyerId:"CLI-002"}));
 assert.throws(()=>proposeVehicleSale({...input,expectedRevision:1}));
 assert.throws(()=>proposeVehicleSale({...input,stock:{...owned,status:"listed",buyerId:null}}));
});
test("rejects duplicate, excessive or out-of-period receipts",()=>{
 const r=input.receipts[0]!;
 for(const receipts of [[r,r],[{...r,amountCents:950001}],[{...r,on:"2026-12-01"}],[{...r,on:"2026-12-07"}],[{...r,amountCents:-1}]]){
   assert.throws(()=>proposeVehicleSale({...input,receipts}),RangeError);
 }
});
test("validates explicit dates and monetary amounts, preserves losses",()=>{
 for(const patch of [{closedOn:"2026-02-30"},{dueOn:"2026-12-01"},{asOf:"2026-12-01"},{additionalDirectCents:NaN},{reviewedTaxCents:-1},{vehicleNetPriceCents:0}]){
   assert.throws(()=>proposeVehicleSale({...input,...patch}),RangeError);
 }
 const r=proposeVehicleSale({...input,vehicleNetPriceCents:700000});
 assert.equal(r.estimatedContributionCents,-55000);assert.ok(r.warnings.includes("negative estimated contribution"));
});
