import test from "node:test";
import assert from "node:assert/strict";
import {forecastTreasury,type CashObligation,type TreasuryInput} from "../src/domain/treasury.ts";
const receivable:CashObligation={id:"INV-001",line:"transport",direction:"in",issuedOn:"2026-12-01",dueOn:"2026-12-10",
 grossCents:150000,status:"recorded",settlements:[{id:"REC-001",on:"2026-12-05",amountCents:50000}]};
const payable:CashObligation={id:"BILL-001",line:"shared",direction:"out",issuedOn:"2026-12-01",dueOn:"2026-12-08",
 grossCents:80000,status:"recorded",settlements:[]};
const overdue:CashObligation={...receivable,id:"INV-002",dueOn:"2026-12-04",grossCents:30000,settlements:[]};
const input:TreasuryInput={asOf:"2026-12-06",through:"2026-12-12",openingBalanceCents:100000,
 minimumBufferCents:50000,expectedCollectionBps:8000,obligations:[receivable,payable,overdue]};
test("does not count prior receipts again and excludes overdue inflow",()=>{
 const r=forecastTreasury(input);
 assert.equal(r.outstanding.receivableCents,130000);assert.equal(r.outstanding.overdueReceivableCents,30000);
 assert.equal(r.forecast.scheduledReceivablesCents,100000);assert.equal(r.forecast.expectedReceiptsCents,80000);
 assert.equal(r.forecast.scheduledPaymentsCents,80000);assert.equal(r.forecast.excludedOrDiscountedReceivablesCents,50000);
 assert.equal(r.forecast.closingBalanceCents,100000);assert.equal(r.forecast.minimumBalanceCents,20000);
 assert.equal(r.forecast.minimumBalanceOn,"2026-12-08");assert.equal(r.forecast.firstBelowBufferOn,"2026-12-08");
 assert.equal(r.forecast.fundingGapToBufferCents,30000);
});
test("same-day payments precede expected receipts in liquidity stress",()=>{
 const r=forecastTreasury({...input,obligations:[receivable,{...payable,dueOn:"2026-12-10",grossCents:130000}]});
 assert.equal(r.forecast.minimumBalanceCents,-30000);assert.equal(r.forecast.closingBalanceCents,50000);
 assert.equal(r.forecast.fundingGapToBufferCents,80000);
});
test("due today is distinct from overdue, both incoming amounts excluded",()=>{
 const r=forecastTreasury({...input,obligations:[{...receivable,dueOn:input.asOf},{...payable,dueOn:input.asOf},overdue]});
 assert.equal(r.outstanding.dueTodayReceivableCents,100000);assert.equal(r.outstanding.overdueReceivableCents,30000);
 assert.equal(r.forecast.expectedReceiptsCents,0);assert.equal(r.forecast.days[0]?.paymentsCents,80000);
});
test("settled, cancelled and out-of-horizon obligations do not create forecast cash",()=>{
 const r=forecastTreasury({...input,obligations:[{...receivable,settlements:[{id:"REC-002",on:"2026-12-05",amountCents:150000}]},
 {...payable,status:"cancelled"},{...overdue,dueOn:"2027-01-01"}]});
 assert.equal(r.excludedRecords,1);assert.equal(r.outstanding.receivableCents,30000);
 assert.equal(r.forecast.expectedReceiptsCents,0);assert.equal(r.forecast.closingBalanceCents,100000);
});
test("rejects duplicated obligation and settlement IDs and excess settlements",()=>{
 assert.throws(()=>forecastTreasury({...input,obligations:[receivable,receivable]}),RangeError);
 assert.throws(()=>forecastTreasury({...input,obligations:[receivable,{...receivable,id:"INV-003"}]}),RangeError);
 assert.throws(()=>forecastTreasury({...input,obligations:[{...receivable,settlements:[{id:"REC-003",on:"2026-12-05",amountCents:150001}]}]}),RangeError);
});
test("rejects inconsistent dates, future records and malformed cash assumptions",()=>{
 for(const patch of [{through:input.asOf},{through:"2028-01-01"},{expectedCollectionBps:10001},{openingBalanceCents:NaN}]){
   assert.throws(()=>forecastTreasury({...input,...patch}),RangeError);
 }
 for(const patch of [{issuedOn:"2026-12-07"},{dueOn:"2026-11-30"},{status:"draft" as const},{settlements:[{id:"REC-004",on:"2026-12-07",amountCents:1000}]}]){
   assert.throws(()=>forecastTreasury({...input,obligations:[{...receivable,...patch}]}),RangeError);
 }
});
