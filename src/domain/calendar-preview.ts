// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure calendar planning over supplied fixtures. No Google API or event mutation.
import {createHash} from "node:crypto";
type Kind="transport"|"meeting"|"delivery"|"maintenance"|"deadline";
type Interval=Readonly<{startUtc:string;endUtc:string}>;
type Busy=Interval&Readonly<{id:string;vehicleId:string|null;resource:"operator"|"vehicle"}>;
export type CalendarPreviewInput=Readonly<{
 workspaceId:string;referenceId:string;kind:Kind;vehicleId:string|null;
 slot:Interval;asOf:string;minimumGapMinutes:number;
 snapshot:Readonly<{workspaceId:string;capturedAt:string;coverage:Interval;
 status:"complete-fixture"|"unknown";busy:readonly Busy[]}>;
}>;
function id(v:string){
 if(typeof v!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v))throw new RangeError("invalid identifier");
 return v;
}
function instant(v:string){
 if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v))throw new RangeError("canonical UTC instant required");
 const t=Date.parse(v);
 if(!Number.isFinite(t)||new Date(t).toISOString()!==v)throw new RangeError("invalid instant");
 return t;
}
function interval(v:Interval){
 const start=instant(v.startUtc),end=instant(v.endUtc);
 if(end<=start)throw new RangeError("invalid interval");
 return {start,end};
}
const localFormatter=new Intl.DateTimeFormat("es-ES",{timeZone:"Europe/Madrid",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZoneName:"shortOffset"});
export function previewCalendarSlot(x:CalendarPreviewInput){
 id(x.workspaceId);id(x.referenceId);
 if(!["transport","meeting","delivery","maintenance","deadline"].includes(x.kind))throw new RangeError("invalid kind");
 if(x.vehicleId!==null)id(x.vehicleId);
 if((x.kind==="transport"||x.kind==="delivery"||x.kind==="maintenance")&&x.vehicleId===null)throw new RangeError("vehicle required");
 if(!Number.isSafeInteger(x.minimumGapMinutes)||x.minimumGapMinutes<0||x.minimumGapMinutes>240)throw new RangeError("invalid gap");
 const now=instant(x.asOf),slot=interval(x.slot),coverage=interval(x.snapshot.coverage),captured=instant(x.snapshot.capturedAt);
 if(slot.start<=now||slot.end-slot.start>24*3600000||captured>now)throw new RangeError("invalid planning time");
 if(x.snapshot.workspaceId!==x.workspaceId)throw new Error("snapshot workspace mismatch");
 if(!["complete-fixture","unknown"].includes(x.snapshot.status)||!Array.isArray(x.snapshot.busy)||x.snapshot.busy.length>5000)throw new RangeError("invalid snapshot");
 const gap=x.minimumGapMinutes*60000,blockers:string[]=[],conflicts:string[]=[];
 if(x.snapshot.status!=="complete-fixture")blockers.push("availability-unknown");
 if(now-captured>5*60000)blockers.push("snapshot-stale");
 if(slot.start-gap<coverage.start||slot.end+gap>coverage.end)blockers.push("coverage-incomplete");
 const seen=new Set<string>();
 const records:readonly Busy[]=x.snapshot.busy;
 for(const b of records){
   id(b.id);if(seen.has(b.id))throw new RangeError("duplicate busy record");seen.add(b.id);
   if(b.resource!=="operator"&&b.resource!=="vehicle")throw new RangeError("invalid resource");
   if(b.resource==="vehicle"&&b.vehicleId===null)throw new RangeError("vehicle resource missing");
   if(b.resource==="operator"&&b.vehicleId!==null)throw new RangeError("unexpected vehicle");
   if(b.vehicleId!==null)id(b.vehicleId);
   const v=interval(b);
   if((b.resource==="operator"||b.vehicleId===x.vehicleId)&&v.start<slot.end+gap&&v.end>slot.start-gap)conflicts.push(b.id);
 }
 if(conflicts.length)blockers.push("resource-conflict");
 const payload={version:1,workspaceId:x.workspaceId,referenceId:x.referenceId,kind:x.kind,vehicleId:x.vehicleId,
 startUtc:x.slot.startUtc,endUtc:x.slot.endUtc,timeZone:"Europe/Madrid",minimumGapMinutes:x.minimumGapMinutes,
 asOf:x.asOf,capturedAt:x.snapshot.capturedAt,coverage:{startUtc:x.snapshot.coverage.startUtc,endUtc:x.snapshot.coverage.endUtc},
 snapshotStatus:x.snapshot.status,busy:records.map(b=>({id:b.id,resource:b.resource,vehicleId:b.vehicleId,startUtc:b.startUtc,endUtc:b.endUtc})).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)};
 return {workspaceId:payload.workspaceId,referenceId:payload.referenceId,kind:payload.kind,vehicleId:payload.vehicleId,
 startUtc:payload.startUtc,endUtc:payload.endUtc,timeZone:payload.timeZone,
 startLocal:localFormatter.format(slot.start),endLocal:localFormatter.format(slot.end),
 durationMinutes:(slot.end-slot.start)/60000,conflictingIds:conflicts.sort(),blockers,
 fingerprint:createHash("sha256").update(JSON.stringify(payload),"utf8").digest("hex"),
 eligibleForLocalReview:blockers.length===0,requiresIndependentReview:true,
 availabilityVerified:false as const,eventCreated:false as const,notificationsSent:false as const,executable:false as const};
}
