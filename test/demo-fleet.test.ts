import test from "node:test";
import assert from "node:assert/strict";
import {demoFleet} from "../src/ui/demo-fleet.ts";
import {renderDemoDashboard} from "../src/ui/demo-dashboard.ts";
test("fleet reference has projected mileage, payload and document alert without clearance",()=>{
 const d=demoFleet(),r=d.scenarios[0].result;
 assert.equal(r.projectedOdometerKm,150110);assert.equal(r.payloadHeadroomKg,350);assert.equal(r.readyForPlanning,true);
 assert.deepEqual(r.warnings,["inspection-renewal-soon"]);assert.equal(r.legalClearance,false);assert.equal(d.executable,false);
});
test("four alternative scenarios fail closed on different blockers",()=>{
 const r=demoFleet().scenarios.slice(1).map(s=>s.result);
 assert.deepEqual(r.map(s=>s.blockers),[["payload-exceeded"],["reservation-conflict"],["insurance-unknown"],["maintenance-distance-due"]]);
 assert.ok(r.every(s=>!s.readyForPlanning&&!s.legalClearance));
});
test("maintenance reserve uses completed costs only",()=>{
 const r=demoFleet().maintenance;
 assert.equal(r.distanceKm,4000);assert.equal(r.actualCompletedCostCents,42000);assert.equal(r.budget.accruedReserveCents,32000);
 assert.equal(r.budget.varianceCents,-10000);assert.equal(r.plannedKnownCostCents,30000);
});
test("history and readiness are separate synthetic snapshots",()=>{
 const d=demoFleet();assert.notEqual(d.vehicle.id,d.maintenance.vehicleId);assert.equal(d.source,"synthetic-fixtures");
 assert.ok(d.records.every(r=>r.vehicleId===d.maintenance.vehicleId));
});
test("fleet page states all blockers and planning limits without executable controls",()=>{
 const html=renderDemoDashboard("/flota","public-demo");
 for(const word of ["Datos sintéticos","ITV próxima a vencer","Carga superior a la capacidad","Reserva incompatible","Seguro sin verificar","Límite de mantenimiento alcanzado","Desviación de reserva","no constituyen autorización de circulación"])assert.ok(html.includes(word),word);
 assert.match(html,/<caption>/);assert.doesNotMatch(html,/<script|<form|<button/);
});
