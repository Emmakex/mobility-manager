import test from "node:test";
import assert from "node:assert/strict";
import {demoAgenda} from "../src/ui/demo-agenda.ts";
import {renderDemoDashboard} from "../src/ui/demo-dashboard.ts";
test("agenda reference and maintenance respect exact thirty minute buffer",()=>{
 const d=demoAgenda();
 assert.equal(d.eligibleCount,2);assert.equal(d.blockedCount,5);
 assert.equal(d.scenarios[0]?.result.eligibleForLocalReview,true);
 assert.equal(d.scenarios[3]?.result.eligibleForLocalReview,true);
 assert.equal(d.scenarios[0]?.result.durationMinutes,150);
});
test("agenda blocks operator and vehicle conflicts independently",()=>{
 const d=demoAgenda();
 assert.deepEqual(d.scenarios[1]?.result.conflictingIds,["DEMO-BUSY-OP"]);
 assert.deepEqual(d.scenarios[2]?.result.conflictingIds,["DEMO-BUSY-VEH"]);
 assert.deepEqual(d.scenarios[1]?.result.blockers,["resource-conflict"]);
 assert.deepEqual(d.scenarios[2]?.result.blockers,["resource-conflict"]);
});
test("unknown stale and incomplete snapshots fail closed",()=>{
 const d=demoAgenda();
 assert.deepEqual(d.scenarios[4]?.result.blockers,["availability-unknown"]);
 assert.deepEqual(d.scenarios[5]?.result.blockers,["snapshot-stale"]);
 assert.deepEqual(d.scenarios[6]?.result.blockers,["coverage-incomplete"]);
});
test("Madrid display and all proposal side effects remain disabled",()=>{
 const d=demoAgenda(),r=d.scenarios[0]!.result;
 assert.match(r.startLocal,/08:00/);assert.match(r.endLocal,/10:30/);
 assert.equal(d.executable,false);assert.equal(d.source,"synthetic-fixtures");
 assert.ok(d.scenarios.every(s=>s.result.timeZone==="Europe/Madrid"&&!s.result.executable&&!s.result.eventCreated&&!s.result.notificationsSent&&!s.result.availabilityVerified));
});
test("agenda view explains independent scenarios and no calendar writes",()=>{
 const html=renderDemoDashboard("/agenda","public-demo");
 for(const word of ["Datos sintéticos","Europe/Madrid","Margen mínimo","Conflicto de recurso","Disponibilidad desconocida","Datos de disponibilidad antiguos","Cobertura insuficiente","no son una agenda confirmada","no hay eventos, reservas ni notificaciones creados"])assert.ok(html.includes(word),word);
 assert.match(html,/<caption>/);assert.doesNotMatch(html,/<script|<form|<button/);
});
