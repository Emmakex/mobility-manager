// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure synthetic audit and reconciliation model. Never performs a write or grants approval.
import {createHash} from "node:crypto";
type Context=Readonly<{workspaceId:string;requestId:string;reviewFingerprint:string;beforeDigest:string;afterDigest:string}>;
type Observation=Readonly<{kind:"simulation-started"|"simulation-acknowledged"|"simulation-uncertain"|"simulation-rejected"|"readback";on:string;observedDigest:string|null}>;
type Entry=Readonly<{sequence:number;previousHash:string;event:Observation;hash:string}>;
type State="unstarted"|"started"|"acknowledged"|"uncertain"|"rejected"|"verified-in-lab"|"unchanged-in-lab"|"conflict-in-lab";
const zero="0".repeat(64);
function digest(v:unknown){return createHash("sha256").update(JSON.stringify(v),"utf8").digest("hex");}
function hex(v:string){
 if(typeof v!=="string"||!/^[a-f0-9]{64}$/.test(v))throw new RangeError("invalid digest");
 return v;
}
function id(v:string){
 if(typeof v!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v))throw new RangeError("invalid identifier");
 return v;
}
function time(v:string){
 if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v))throw new RangeError("invalid timestamp");
 const t=Date.parse(v);
 if(!Number.isFinite(t)||new Date(t).toISOString()!==v)throw new RangeError("invalid timestamp");
 return t;
}
function context(x:Context){
 const c={workspaceId:id(x.workspaceId),requestId:id(x.requestId),reviewFingerprint:hex(x.reviewFingerprint),
   beforeDigest:hex(x.beforeDigest),afterDigest:hex(x.afterDigest)};
 if(c.beforeDigest===c.afterDigest)throw new RangeError("identical snapshots");
 return c;
}
function event(x:Observation):Observation{
 time(x.on);
 if(!["simulation-started","simulation-acknowledged","simulation-uncertain","simulation-rejected","readback"].includes(x.kind))throw new RangeError("invalid event");
 if(x.kind==="readback"){
   if(x.observedDigest===null)throw new RangeError("readback digest required");
   hex(x.observedDigest);
 }else if(x.observedDigest!==null)throw new RangeError("unexpected digest");
 return {kind:x.kind,on:x.on,observedDigest:x.observedDigest};
}
function transition(s:State,e:Observation,c:Context):State{
 if(s==="unstarted"&&e.kind==="simulation-started")return "started";
 if(s==="started"){
   if(e.kind==="simulation-acknowledged")return "acknowledged";
   if(e.kind==="simulation-uncertain")return "uncertain";
   if(e.kind==="simulation-rejected")return "rejected";
 }
 if((s==="started"||s==="acknowledged"||s==="uncertain")&&e.kind==="readback"){
   if(e.observedDigest===c.afterDigest)return "verified-in-lab";
   if(e.observedDigest===c.beforeDigest)return "unchanged-in-lab";
   return "conflict-in-lab";
 }
 throw new Error("invalid or duplicate transition");
}
function replay(c:Context,entries:readonly Entry[]){
 if(!Array.isArray(entries)||entries.length>3)throw new RangeError("invalid journal length");
 const records:readonly Entry[]=entries;
 let state:State="unstarted",head=zero,last=-Infinity;
 for(let i=0;i<records.length;i++){
   const r=records[i]!,e=event(r.event),t=time(e.on);
   if(t<last||r.sequence!==i+1||r.previousHash!==head)throw new Error("journal order mismatch");
   const expected=digest({context:c,sequence:i+1,previousHash:head,event:e});
   if(r.hash!==expected)throw new Error("journal integrity mismatch");
   state=transition(state,e,c);head=expected;last=t;
 }
 return {state,head,last};
}
export function inspectReconciliationLab(x:Context,entries:readonly Entry[]){
 const c=context(x),r=replay(c,entries);
 return {workspaceId:c.workspaceId,requestId:c.requestId,state:r.state,head:r.head,eventCount:entries.length,
   requiresManualReview:r.state!=="verified-in-lab"&&r.state!=="unstarted",
   retryAllowed:false as const,authenticated:false as const,executable:false as const};
}
export function appendReconciliationObservation(x:Context,entries:readonly Entry[],observation:Observation,expectedHead:string):readonly Entry[]{
 const c=context(x),r=replay(c,entries),e=event(observation);
 if(hex(expectedHead)!==r.head||time(e.on)<r.last)throw new Error("stale journal head or timestamp");
 transition(r.state,e,c);
 const payload={sequence:entries.length+1,previousHash:r.head,event:e};
 const entry={...payload,hash:digest({context:c,...payload})};
 return Object.freeze([...entries,Object.freeze({...entry,event:Object.freeze(e)})]);
}
