import test from "node:test";
import assert from "node:assert/strict";
import {demoReviews} from "../src/ui/demo-reviews.ts";
import {renderDemoDashboard} from "../src/ui/demo-dashboard.ts";
test("review preview binds exact fictional diff and expiry",()=>{
 const d=demoReviews();
 assert.deepEqual(d.pending.diff,[{field:"Municipio",before:"Barcelona",after:"Granollers"}]);
 assert.equal(d.pending.expiresAt,"2026-12-06T14:15:00.000Z");
 assert.match(d.pending.reviewFingerprint,/^[a-f0-9]{64}$/);assert.equal(d.pending.executable,false);
});
test("alternative review outcomes never authorize an operation",()=>{
 const d=demoReviews();
 assert.equal(d.reviewed.status,"reviewed-in-lab");assert.equal(d.rejected.status,"rejected-in-lab");
 assert.ok([d.reviewed,d.rejected].every(x=>!x.authenticated&&!x.approvalGranted&&!x.executable));
});
test("independent audit examples distinguish acknowledgment and verified readback",()=>{
 const d=demoReviews();
 assert.deepEqual(d.audits.map(x=>x.result.state),["acknowledged","uncertain","verified-in-lab","unchanged-in-lab","conflict-in-lab"]);
 assert.deepEqual(d.audits.map(x=>x.result.eventCount),[2,2,3,3,3]);
 assert.ok(d.audits.every(x=>!x.result.retryAllowed&&!x.result.executable&&!x.result.authenticated));
 assert.equal(d.audits[0]?.result.requiresManualReview,true);
});
test("external proposals do not send mail or create events",()=>{
 const d=demoReviews();
 assert.equal(d.mail.eligibleForLocalReview,true);assert.equal(d.blockedMail.eligibleForLocalReview,false);
 assert.ok([d.mail,d.blockedMail].every(x=>!x.sendEnabled&&!x.approvalGranted&&!x.executable));
 assert.equal(d.calendar.eventCreated,false);assert.equal(d.calendar.availabilityVerified,false);
});
test("review view is synthetic, separates audit from authorization and lacks action controls",()=>{
 const d=demoReviews(),html=renderDemoDashboard("/revisiones","public-demo");
 assert.equal(d.executable,false);assert.equal(d.source,"synthetic-fixtures");
 for(const word of ["Datos sintéticos","Aprobaciones reales","Huella de revisión","Acuse recibido, sin verificación","Conflicto en laboratorio","No hay diario persistente de operaciones reales","No se permite ejecutar, reintentar ni aprobar"])assert.ok(html.includes(word),word);
 assert.match(html,/<caption>/);assert.doesNotMatch(html,/<script|<form|<button/);
});
