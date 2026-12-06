import test from "node:test";
import assert from "node:assert/strict";
import {previewCalendarSlot,type CalendarPreviewInput} from "../src/domain/calendar-preview.ts";
const input:CalendarPreviewInput={workspaceId:"LAB-001",referenceId:"OP-001",kind:"transport",vehicleId:"VEH-001",
 slot:{startUtc:"2026-12-10T08:00:00.000Z",endUtc:"2026-12-10T10:00:00.000Z"},asOf:"2026-12-06T14:00:00.000Z",minimumGapMinutes:30,
 snapshot:{workspaceId:"LAB-001",capturedAt:"2026-12-06T13:59:00.000Z",status:"complete-fixture",coverage:{startUtc:"2026-12-10T00:00:00.000Z",endUtc:"2026-12-11T00:00:00.000Z"},busy:[]}};
const busy={id:"BUSY-001",resource:"operator" as const,vehicleId:null,startUtc:"2026-12-10T10:00:00.000Z",endUtc:"2026-12-10T11:00:00.000Z"};
test("plans UTC interval with Madrid display and no live availability or event",()=>{
 const r=previewCalendarSlot(input);assert.equal(r.durationMinutes,120);assert.equal(r.eligibleForLocalReview,true);
 assert.match(r.startLocal,/09:00/);assert.equal(r.availabilityVerified,false);assert.equal(r.eventCreated,false);assert.equal(r.notificationsSent,false);assert.equal(r.executable,false);
});
test("blocks operator conflicts and enforces exact half-open buffer boundary",()=>{
 const run=(startUtc:string)=>previewCalendarSlot({...input,snapshot:{...input.snapshot,busy:[{...busy,startUtc}]}});
 assert.deepEqual(run(busy.startUtc).conflictingIds,[busy.id]);
 assert.equal(run("2026-12-10T10:30:00.000Z").eligibleForLocalReview,true);
});
test("blocks same vehicle even when operator is free, excludes other vehicle",()=>{
 const v={...busy,resource:"vehicle" as const,vehicleId:"VEH-001"};
 assert.equal(previewCalendarSlot({...input,snapshot:{...input.snapshot,busy:[v]}}).eligibleForLocalReview,false);
 assert.equal(previewCalendarSlot({...input,snapshot:{...input.snapshot,busy:[{...v,vehicleId:"VEH-002"}]}}).eligibleForLocalReview,true);
});
test("fails closed on unknown, stale and incomplete coverage",()=>{
 const r=previewCalendarSlot({...input,snapshot:{...input.snapshot,status:"unknown",capturedAt:"2026-12-06T13:50:00.000Z",coverage:input.slot}});
 assert.deepEqual(r.blockers,["availability-unknown","snapshot-stale","coverage-incomplete"]);
});
test("absolute time handles repeated autumn hour without ambiguity",()=>{
 const r=previewCalendarSlot({...input,asOf:"2026-10-24T12:00:00.000Z",minimumGapMinutes:0,
 slot:{startUtc:"2026-10-25T00:30:00.000Z",endUtc:"2026-10-25T01:30:00.000Z"},
 snapshot:{...input.snapshot,capturedAt:"2026-10-24T12:00:00.000Z",coverage:{startUtc:"2026-10-25T00:00:00.000Z",endUtc:"2026-10-25T03:00:00.000Z"}}});
 assert.equal(r.durationMinutes,60);assert.match(r.startLocal,/02:30/);assert.match(r.endLocal,/02:30/);assert.notEqual(r.startLocal,r.endLocal);
});
test("rejects malformed or mismatched snapshots and fingerprints changed slot",()=>{
 assert.throws(()=>previewCalendarSlot({...input,vehicleId:null}));
 assert.throws(()=>previewCalendarSlot({...input,slot:{...input.slot,startUtc:"2026-12-10T09:00:00"}}));
 assert.throws(()=>previewCalendarSlot({...input,snapshot:{...input.snapshot,workspaceId:"OTHER"}}));
 assert.throws(()=>previewCalendarSlot({...input,snapshot:{...input.snapshot,busy:[busy,busy]}}));
 assert.notEqual(previewCalendarSlot(input).fingerprint,previewCalendarSlot({...input,minimumGapMinutes:15}).fingerprint);
});
