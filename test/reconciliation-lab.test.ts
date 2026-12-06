import test from "node:test";
import assert from "node:assert/strict";
import {appendReconciliationObservation,inspectReconciliationLab} from "../src/crm/reconciliation-lab.ts";
const c={workspaceId:"LAB-001",requestId:"REV-001",reviewFingerprint:"a".repeat(64),beforeDigest:"b".repeat(64),afterDigest:"c".repeat(64)};
type E=Parameters<typeof appendReconciliationObservation>[2];
type J=Parameters<typeof appendReconciliationObservation>[1];
const at="2026-12-06T14:00:00.000Z";
const add=(j:J,kind:E["kind"],observedDigest:string|null=null)=>appendReconciliationObservation(c,j,{kind,on:at,observedDigest},inspectReconciliationLab(c,j).head);
const start=()=>add([],"simulation-started");
test("acknowledgment alone never verifies a change",()=>{
 const j=add(start(),"simulation-acknowledged");
 const r=inspectReconciliationLab(c,j);assert.equal(r.state,"acknowledged");assert.equal(r.requiresManualReview,true);
 assert.equal(r.retryAllowed,false);assert.equal(r.executable,false);assert.equal(r.authenticated,false);
 assert.equal(inspectReconciliationLab(c,add(j,"readback",c.afterDigest)).state,"verified-in-lab");
});
test("uncertain result can be reconciled but cannot be replayed",()=>{
 const j=add(start(),"simulation-uncertain");
 assert.throws(()=>add(j,"simulation-started"));
 assert.equal(inspectReconciliationLab(c,add(j,"readback",c.beforeDigest)).state,"unchanged-in-lab");
 assert.equal(inspectReconciliationLab(c,add(j,"readback",c.afterDigest)).state,"verified-in-lab");
 const r=inspectReconciliationLab(c,add(j,"readback","d".repeat(64)));
 assert.equal(r.state,"conflict-in-lab");assert.equal(r.retryAllowed,false);assert.equal(r.requiresManualReview,true);
});
test("rejects terminal replay, duplicate start and invalid sequencing",()=>{
 const j=start();assert.throws(()=>add(j,"simulation-started"));
 assert.throws(()=>add([],"simulation-acknowledged"));
 const terminal=add(j,"simulation-rejected");
 assert.throws(()=>add(terminal,"readback",c.afterDigest));
 assert.throws(()=>add(terminal,"simulation-started"));
});
test("detects altered event, context, order and hash",()=>{
 const j=add(start(),"simulation-uncertain");
 assert.throws(()=>inspectReconciliationLab({...c,workspaceId:"LAB-002"},j));
 assert.throws(()=>inspectReconciliationLab(c,[...j].reverse()));
 assert.throws(()=>inspectReconciliationLab(c,[{...j[0]!,hash:"f".repeat(64)},j[1]!]));
 assert.throws(()=>inspectReconciliationLab(c,[j[0]!,{...j[1]!,event:{...j[1]!.event,kind:"simulation-acknowledged"}}]));
});
test("rejects stale head and backwards time without mutating journal",()=>{
 const j=start();
 assert.throws(()=>appendReconciliationObservation(c,j,{kind:"simulation-uncertain",on:at,observedDigest:null},"0".repeat(64)));
 assert.throws(()=>appendReconciliationObservation(c,j,{kind:"simulation-uncertain",on:"2026-12-06T13:59:00.000Z",observedDigest:null},j[0]!.hash));
 assert.equal(j.length,1);assert.equal(inspectReconciliationLab(c,j).state,"started");
});
test("requires valid distinct snapshot digests and complete readback",()=>{
 assert.throws(()=>inspectReconciliationLab({...c,afterDigest:c.beforeDigest},[]),RangeError);
 assert.throws(()=>add(start(),"readback"),RangeError);
 assert.throws(()=>add(start(),"readback","bad"),RangeError);
 assert.throws(()=>add([],"simulation-started",c.afterDigest),RangeError);
});
