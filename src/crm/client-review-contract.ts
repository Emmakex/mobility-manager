// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure synthetic review contract. Not an authenticated approval surface or executable grant.
import {createHash} from "node:crypto";
import {previewClientChange,type ClientChangeInput} from "./client-change-plan.ts";
type ReviewContext=Readonly<{workspaceId:string;requesterId:string;ownerId:string}>;
type ReviewInput=Readonly<{change:ClientChangeInput;context:ReviewContext;createdAt:string;validMinutes:number;requestId:string}>;
function id(v:string){
 if(typeof v!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v))throw new RangeError("invalid identifier");
 return v;
}
function instant(v:string){
 if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v))throw new RangeError("invalid timestamp");
 const t=Date.parse(v);
 if(!Number.isFinite(t)||new Date(t).toISOString()!==v)throw new RangeError("invalid timestamp");
 return t;
}
function hash(v:unknown){return createHash("sha256").update(JSON.stringify(v),"utf8").digest("hex");}
export function prepareClientReview(x:ReviewInput){
 const start=instant(x.createdAt);
 if(!Number.isSafeInteger(x.validMinutes)||x.validMinutes<1||x.validMinutes>60)throw new RangeError("invalid review lifetime");
 const preview=previewClientChange(x.change);
 const payload={version:1,kind:"client-change-review",requestId:id(x.requestId),
   workspaceId:id(x.context.workspaceId),requesterId:id(x.context.requesterId),ownerId:id(x.context.ownerId),
   clientId:preview.clientId,baseRevision:preview.baseRevision,previewFingerprint:preview.fingerprint,
   createdAt:x.createdAt,expiresAt:new Date(start+x.validMinutes*60000).toISOString()};
 return {...payload,reviewFingerprint:hash(payload),diff:preview.diff,status:"pending-review" as const,executable:false as const};
}
type ReviewObservation=Readonly<{
 workspaceId:string;reviewerId:string;surface:"owner-review-lab"|"mcp-lab";
 reviewFingerprint:string;decision:"accept-for-review"|"reject";observedAt:string;
}>;
export function evaluateReviewObservation(input:ReviewInput,observation:ReviewObservation,current:ClientChangeInput){
 const review=prepareClientReview(input),now=instant(observation.observedAt);
 id(observation.workspaceId);id(observation.reviewerId);
 if(observation.surface!=="owner-review-lab"||observation.workspaceId!==review.workspaceId||observation.reviewerId!==review.ownerId)throw new Error("review context mismatch");
 if(observation.decision!=="accept-for-review"&&observation.decision!=="reject")throw new RangeError("invalid review decision");
 if(observation.reviewFingerprint!==review.reviewFingerprint)throw new Error("review fingerprint mismatch");
 if(now<instant(review.createdAt)||now>=instant(review.expiresAt))throw new Error("review outside validity window");
 if(previewClientChange(current).fingerprint!==review.previewFingerprint)throw new Error("proposal changed");
 // A lab observation is never proof of human identity, consent, or authorization.
 return {requestId:review.requestId,workspaceId:review.workspaceId,reviewFingerprint:review.reviewFingerprint,
   observedAt:observation.observedAt,decision:observation.decision,
   status:observation.decision==="reject"?"rejected-in-lab":"reviewed-in-lab",
   authenticated:false as const,approvalGranted:false as const,executable:false as const};
}
