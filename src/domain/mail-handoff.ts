// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Local review preview only. No Mail Manager calls, reservations, approvals or sending.
import {createHash} from "node:crypto";
export type MailHandoffInput=Readonly<{
 workspaceId:string;clientId:string;contactId:string;outreachId:string;opportunityId:string;
 purpose:"first-contact"|"proposal"|"follow-up";
 recipient:string;subject:string;body:string;evidenceUrl:string;
 channelReviewed:boolean;basisReviewed:boolean;doNotContact:boolean;
 suppression:"clear"|"blocked"|"unknown";
 priorContact:"none"|"recorded"|"unknown";
}>;
function id(v:string){
 if(typeof v!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v))throw new RangeError("invalid identifier");
 return v;
}
function text(v:string,max:number,multiline=false){
 if(typeof v!=="string"||!v.trim()||v.length>max||
 (multiline?/[\u0000-\u0009\u000b-\u001f\u007f]/:/[\u0000-\u001f\u007f]/).test(v))throw new RangeError("invalid draft text");
 return v;
}
function email(v:string){
 if(typeof v!=="string"||v.length>254||!/^[A-Za-z0-9.!#$%&'*+/=?^_{}|~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(v))throw new RangeError("single recipient required");
 return v;
}
function evidence(v:string){
 if(typeof v!=="string"||v.length>1000||/[\s\u0000-\u001f]/.test(v))throw new RangeError("invalid evidence reference");
 const u=new URL(v);
 if(u.protocol!=="https:"||u.username||u.password||u.hash)throw new RangeError("HTTPS evidence reference required");
 return u.href;
}
export function previewMailHandoff(x:MailHandoffInput){
 if(!["first-contact","proposal","follow-up"].includes(x.purpose))throw new RangeError("invalid purpose");
 if(typeof x.channelReviewed!=="boolean"||typeof x.basisReviewed!=="boolean"||typeof x.doNotContact!=="boolean")throw new RangeError("invalid review flags");
 if(!["clear","blocked","unknown"].includes(x.suppression)||!["none","recorded","unknown"].includes(x.priorContact))throw new RangeError("invalid contact state");
 const draft={version:1,brand:"kairoseth",workspaceId:id(x.workspaceId),clientId:id(x.clientId),contactId:id(x.contactId),
 outreachId:id(x.outreachId),opportunityId:id(x.opportunityId),purpose:x.purpose,
 recipient:email(x.recipient),subject:text(x.subject,160),body:text(x.body,12000,true),evidenceUrl:evidence(x.evidenceUrl)};
 const review={channelReviewed:x.channelReviewed,basisReviewed:x.basisReviewed,doNotContact:x.doNotContact,
 suppression:x.suppression,priorContact:x.priorContact};
 const blockers:string[]=[];
 if(!review.channelReviewed)blockers.push("channel-not-reviewed");
 if(!review.basisReviewed)blockers.push("contact-basis-not-reviewed");
 if(review.doNotContact)blockers.push("do-not-contact");
 if(review.suppression!=="clear")blockers.push("suppression-not-clear");
 // Existing first-contact outbox deduplicates leads and recipients. Do not model a bypass for follow-ups.
 if(x.purpose!=="first-contact")blockers.push("separate-message-workflow-required");
 if(review.priorContact!=="none")blockers.push("prior-contact-not-clear");
 const fingerprint=createHash("sha256").update(JSON.stringify({draft,review}),"utf8").digest("hex");
 return {draft,review,fingerprint,blockers,eligibleForLocalReview:blockers.length===0,
 status:"preview-only" as const,requiresIndependentReview:true,authenticated:false as const,
 reservationCreated:false as const,approvalGranted:false as const,sendEnabled:false as const,
 executable:false as const};
}
