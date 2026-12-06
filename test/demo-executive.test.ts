import test from "node:test";
import assert from "node:assert/strict";
import {executiveScenarios} from "../src/ui/demo-executive.ts";
import {renderDemoDashboard} from "../src/ui/demo-dashboard.ts";
test("transport scenario is computed by the existing domain engine",()=>{
 const r=executiveScenarios().transport;
 assert.equal(r.capacity.maximumJobs,53);
 assert.equal(r.totals.revenueCents,500000);
 assert.equal(r.totals.availableForOwnerBeforeTaxCents,303600);
 assert.equal(r.totals.economicProfitCents,87600);
});
test("consolidated operating example separates three activities",()=>{
 const r=executiveScenarios().finance;
 assert.equal(r.total.netRevenueCents,1510000);
 assert.equal(r.total.estimatedOperatingResultCents,548000);
 assert.equal(r.lines.length,3);
});
test("treasury identifies buffer deficit and excludes overdue receipts",()=>{
 const r=executiveScenarios().treasury;
 assert.equal(r.forecast.minimumBalanceCents,20000);
 assert.equal(r.forecast.fundingGapToBufferCents,30000);
 assert.equal(r.forecast.closingBalanceCents,100000);
 assert.equal(r.outstanding.overdueReceivableCents,30000);
});
test("executive view uses clearly labeled separate scenarios",()=>{
 const html=renderDemoDashboard("/");
 assert.match(html,/Escenarios independientes/);assert.match(html,/Déficit respecto al colchón/);
 assert.match(html,/Resultados reales no disponibles/);assert.doesNotMatch(html,/<script|<form|<button/);
});
test("finance view shows all three explanations and daily forecast",()=>{
 const html=renderDemoDashboard("/finanzas","public-demo");
 assert.match(html,/Ejemplo A/);assert.match(html,/Ejemplo B/);assert.match(html,/Ejemplo C/);
 assert.match(html,/No sumar al ejemplo A/);assert.match(html,/No es un saldo bancario/);
 assert.match(html,/2026-12-13/);assert.match(html,/Demostración pública/);assert.doesNotMatch(html,/<script|<form|<button/);
});
