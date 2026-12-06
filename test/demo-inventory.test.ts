import test from "node:test";
import assert from "node:assert/strict";
import {demoInventory} from "../src/ui/demo-inventory.ts";
import {renderDemoDashboard} from "../src/ui/demo-dashboard.ts";
test("inventory separates owned capital from brokerage fee",()=>{
 const i=demoInventory().inventory;
 assert.equal(i.ownedCapitalCents,700000);assert.equal(i.brokerageIncurredCostCents,15000);
 assert.equal(i.capitalUsedCents,715000);assert.equal(i.capitalHeadroomCents,285000);
 assert.equal(i.estimatedBrokerageFeeCents,60000);
});
test("appraisal displays central and conservative purchase limits",()=>{
 const a=demoInventory().appraisal;
 assert.equal(a.cost.totalCents,765000);assert.equal(a.maximumPurchaseCents,642500);
 assert.equal(a.conservativeMaximumPurchaseCents,561750);assert.equal(a.meetsConservativeAndCapital,false);
});
test("buyer matching excludes unknown total price",()=>{
 const m=demoInventory().matching;
 assert.equal(m.totalMatches,1);assert.equal(m.excluded.priceUnknown,1);
 assert.equal(m.matches[0]?.buyerPriceCents,990000);assert.equal(m.matches[0]?.budgetHeadroomCents,10000);
});
test("closing proposals separate company revenue and outstanding receipts",()=>{
 const d=demoInventory(),[a,b]=d.sales;
 assert.equal(a?.companyRevenueCents,950000);assert.equal(a?.estimatedContributionCents,195000);
 assert.equal(a?.receivable.outstandingCents,750000);assert.equal(b?.companyRevenueCents,60000);
 assert.equal(b?.estimatedContributionCents,45000);assert.equal(b?.receivable.outstandingCents,72600);
 assert.ok(d.stock.every(s=>s.status==="listed"));assert.ok(d.sales.every(s=>s.status==="proposed"&&!d.stock.some(x=>x.id===s.proposedStock.id)));
});
test("automotive view is synthetic and has no executable controls",()=>{
 const d=demoInventory(),html=renderDemoDashboard("/inventario","public-demo");
 assert.equal(d.executable,false);assert.equal(d.source,"synthetic-fixtures");
 for(const word of ["Datos sintéticos","Capital en vehículos propios","Comisión estimada","Compra máxima conservadora","Precio total desconocido","Pendiente de cobro","Sin ventas ni cobros reales"])assert.ok(html.includes(word),word);
 assert.match(html,/<caption>/);assert.doesNotMatch(html,/<script|<form|<button/);
});
