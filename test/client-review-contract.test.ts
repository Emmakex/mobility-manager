import test from "node:test";
import assert from "node:assert/strict";
import {prepareClientReview,evaluateReviewObservation} from "../src/crm/client-review-contract.ts";
import type {ClientChangeInput} from "../src/crm/client-change-plan.ts";
const change:ClientChangeInput={snapshot:{clientId:"CLI-001",revision:"a".repeat(64),values:{"Nombre o empresa":"Empresa ficticia","Sector":"Comercio","Municipio":"Barcelona","Notas":""}},changes:{Municipio:"Granollers"}};
const input={change,context:{workspaceId:"LAB-001",requesterId:"REQUESTER-LAB",ownerId:"OWNER-LAB"},createdAt:"2026-12-06T14:00:00.000Z",validMinutes:15,requestId:"REV-001"};
const review=prepareClientReview(input);
const observation={workspaceId:"LAB-001",reviewerId:"OWNER-LAB",surface:"owner-review-lab" as const,reviewFingerprint:review.reviewFingerprint,decision:"accept-for-review" as const,observedAt:"2026-12-06T14:05:00.000Z"};
test("binds exact preview, context, lifetime and review request",()=>{
 assert.equal(review.expiresAt,"2026-12-06T14:15:00.000Z");
 assert.equal(review.executable,false);assert.equal(review.status,"pending-review");
 assert.match(review.reviewFingerprint,/^[a-f0-9]{64}$/);
 assert.deepEqual(prepareClientReview(input),review);
});
test("lab acceptance and rejection never grant approval or execution",()=>{
 const a=evaluateReviewObservation(input,observation,change);
 assert.equal(a.status,"reviewed-in-lab");assert.equal(a.authenticated,false);assert.equal(a.approvalGranted,false);assert.equal(a.executable,false);
 const r=evaluateReviewObservation(input,{...observation,decision:"reject"},change);
 assert.equal(r.status,"rejected-in-lab");assert.equal(r.approvalGranted,false);
});
test("rejects mismatched owner, workspace and MCP observation",()=>{
 assert.throws(()=>evaluateReviewObservation(input,{...observation,reviewerId:"REQUESTER-LAB"},change));
 assert.throws(()=>evaluateReviewObservation(input,{...observation,workspaceId:"LAB-002"},change));
 assert.throws(()=>evaluateReviewObservation(input,{...observation,surface:"mcp-lab"},change));
});
test("rejects expired, premature and malformed observations",()=>{
 for(const observedAt of ["2026-12-06T13:59:59.999Z","2026-12-06T14:15:00.000Z","2026-02-30T14:00:00.000Z"]){
   assert.throws(()=>evaluateReviewObservation(input,{...observation,observedAt},change));
 }
});
test("rejects altered proposal, base revision, request or review fingerprint",()=>{
 assert.throws(()=>evaluateReviewObservation(input,observation,{...change,changes:{Municipio:"Mataró"}}));
 assert.throws(()=>evaluateReviewObservation(input,observation,{...change,snapshot:{...change.snapshot,revision:"b".repeat(64)}}));
 assert.throws(()=>evaluateReviewObservation({...input,requestId:"REV-002"},observation,change));
 assert.throws(()=>evaluateReviewObservation(input,{...observation,reviewFingerprint:"0".repeat(64)},change));
});
test("rejects invalid review identity and excessive or noninteger lifetime",()=>{
 for(const validMinutes of [0,61,1.5,NaN])assert.throws(()=>prepareClientReview({...input,validMinutes}),RangeError);
 assert.throws(()=>prepareClientReview({...input,context:{...input.context,ownerId:"=1"}}),RangeError);
});
