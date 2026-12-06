import test from "node:test";
import assert from "node:assert/strict";
import {previewMailHandoff,type MailHandoffInput} from "../src/domain/mail-handoff.ts";
const input:MailHandoffInput={workspaceId:"LAB-001",clientId:"CLI-001",contactId:"CON-001",outreachId:"OUT-001",opportunityId:"OPP-001",
 purpose:"first-contact",recipient:"buyer@example.test",subject:"Transporte de prueba",body:"Hola,\nPropuesta ficticia.",evidenceUrl:"https://example.test/contact",
 channelReviewed:true,basisReviewed:true,doNotContact:false,suppression:"clear",priorContact:"none"};
test("creates exact local preview without reservation or sending",()=>{
 const r=previewMailHandoff(input);assert.equal(r.draft.brand,"kairoseth");assert.equal(r.eligibleForLocalReview,true);
 assert.equal(r.reservationCreated,false);assert.equal(r.approvalGranted,false);assert.equal(r.sendEnabled,false);assert.equal(r.executable,false);
 assert.equal(r.authenticated,false);assert.deepEqual(previewMailHandoff(input),r);
});
test("blocks unknown or confirmed suppression and do-not-contact",()=>{
 for(const suppression of ["unknown","blocked"] as const)assert.equal(previewMailHandoff({...input,suppression}).eligibleForLocalReview,false);
 assert.ok(previewMailHandoff({...input,doNotContact:true}).blockers.includes("do-not-contact"));
});
test("requires reviewed channel, declared basis and no prior contact",()=>{
 const r=previewMailHandoff({...input,channelReviewed:false,basisReviewed:false,priorContact:"unknown"});
 assert.equal(r.blockers.length,3);assert.equal(r.eligibleForLocalReview,false);
 assert.equal(previewMailHandoff({...input,priorContact:"recorded"}).eligibleForLocalReview,false);
});
test("does not bypass first-contact deduplication for later messages",()=>{
 for(const purpose of ["proposal","follow-up"] as const)assert.ok(previewMailHandoff({...input,purpose}).blockers.includes("separate-message-workflow-required"));
});
test("fingerprint binds message, identity and review snapshot",()=>{
 const a=previewMailHandoff(input);
 for(const patch of [{recipient:"other@example.test"},{body:"Nuevo contenido"},{workspaceId:"LAB-002"},{doNotContact:true}]){
   assert.notEqual(previewMailHandoff({...input,...patch}).fingerprint,a.fingerprint);
 }
});
test("rejects malformed or multiple recipient, injected header and unsafe evidence",()=>{
 for(const patch of [{recipient:"a@example.test,b@example.test"},{subject:"a\nb"},{body:"\u0000"},{evidenceUrl:"http://example.test"},{evidenceUrl:"https://user:pass@example.test"},{contactId:"../x"}]){
   assert.throws(()=>previewMailHandoff({...input,...patch}));
 }
});
