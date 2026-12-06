import test from "node:test";
import assert from "node:assert/strict";
import {demoTransport} from "../src/ui/demo-transport.ts";
import {renderDemoDashboard} from "../src/ui/demo-dashboard.ts";
test("operation includes empty return and full economic costs",()=>{
 const d=demoTransport(),t=d.estimate;assert.equal(t.totalMetres,100000);assert.equal(t.durationMinutes,180);
 assert.equal(t.costs.fuelCents,1360);assert.equal(t.costs.ownerTimeCents,5400);assert.equal(t.fullEconomicCostCents,9998);assert.equal(t.suggestedPriceCents,12498);
});
test("minimum commercial price is distinct from break-even and target",()=>{
 const d=demoTransport();assert.equal(d.quotes[0].internal.minimumPriceCents,11109);
 assert.equal(d.estimate.breakEvenPriceCents,9998);assert.equal(d.quotes[0].internal.targetPriceCents,12498);
});
test("three discounts exercise all pricing policies",()=>{
 const q=demoTransport().quotes;assert.deepEqual(q.map(x=>x.internal.pricingPolicy),["meets-target","below-target","below-minimum"]);
 assert.deepEqual(q.map(x=>x.amounts.netPriceCents),[13500,12000,9750]);
 assert.equal(q[0].amounts.grossPriceCents,16335);assert.equal(q[2].internal.economicProfitCents,-248);
});
test("all quotes remain synthetic drafts and require review",()=>{
 const d=demoTransport();assert.equal(d.executable,false);assert.equal(d.source,"synthetic-fixtures");
 for(const q of d.quotes){assert.equal(q.status,"draft");assert.equal(q.requiresReview,true);assert.equal(q.estimateOnly,true);}
});
test("transport view discloses assumptions and all three pricing outcomes",()=>{
 const html=renderDemoDashboard("/transportes","public-demo");
 for(const term of ["Datos sintéticos","Hipótesis ficticias","Coste completo","Precio mínimo comercial","Cumple objetivo","Revisar margen","Por debajo del mínimo","IVA del 21 % supuesto"])assert.ok(html.includes(term),term);
 assert.match(html,/<caption>/);assert.match(html,/href="\/finanzas"/);assert.doesNotMatch(html,/<form/);assert.match(html,/src="\/transport-calculator.js"/);
});
