// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure proposed operation lifecycle. No authority to approve, book, dispatch or persist.
import {draftTransportQuote,type CommercialQuoteInput} from "./transport-commercial-quote.ts";
import {transportMargin,MAX_CENTS,MAX_METRES,MAX_MINUTES,type TransportInput} from "./finance.ts";
type Status="accepted"|"scheduled"|"in-progress"|"completed"|"cancelled";
type Actual=Readonly<TransportInput>;
export type TransportJob=Readonly<{
  id:string;clientId:string;quoteId:string;revision:number;status:Status;
  acceptedOn:string;lastEventOn:string;plannedRevenueCents:number;plannedMetres:number;plannedMinutes:number;
  vehicleId:string|null;serviceOn:string|null;startedOn:string|null;
  actual:Actual|null;completedOn:string|null;cancelledOn:string|null;reason:string|null;
}>;
type Event=(
  {kind:"schedule";vehicleId:string;serviceOn:string}
  |{kind:"start"}
  |{kind:"complete";actual:Actual}
  |{kind:"cancel";reason:string}
)&{on:string;expectedRevision:number};
function id(s:string){
  if(typeof s!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(s))throw new RangeError("invalid record identifier");
  return s;
}
function date(s:string){
  if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<"2000-01-01"||s>"2099-12-31")throw new RangeError("invalid date");
  const t=Date.parse(s+"T00:00:00Z");
  if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==s)throw new RangeError("invalid date");
  return s;
}
function integer(v:number,min:number,max:number){
  if(!Number.isSafeInteger(v)||v<min||v>max)throw new RangeError("invalid integer");
  return v;
}
export function proposeAcceptedJob(x:Readonly<{id:string;clientId:string;quoteId:string;quote:CommercialQuoteInput;acceptedOn:string}>):TransportJob{
  const q=draftTransportQuote(x.quote),on=date(x.acceptedOn);
  if(!q.internal.meetsMinimum||on<q.issuedOn||on>q.validThrough)throw new Error("quote not eligible");
  // This is a proposed record, not proof of actual customer consent.
  return Object.freeze({id:id(x.id),clientId:id(x.clientId),quoteId:id(x.quoteId),revision:0,status:"accepted",
    acceptedOn:on,lastEventOn:on,plannedRevenueCents:q.amounts.netPriceCents,
    plannedMetres:x.quote.operation.loadedMetres+x.quote.operation.emptyMetres,
    plannedMinutes:x.quote.operation.drivingMinutes+x.quote.operation.serviceMinutes,
    vehicleId:null,serviceOn:null,startedOn:null,actual:null,completedOn:null,cancelledOn:null,reason:null});
}
export function proposeJobTransition(job:TransportJob,event:Event):TransportJob{
  // Caller must supply a trusted, previously validated aggregate; revision is not durable CAS.
  if(!Number.isSafeInteger(job.revision)||job.revision<0||job.revision>=Number.MAX_SAFE_INTEGER||event.expectedRevision!==job.revision)throw new Error("stale revision");
  const on=date(event.on);
  if(on<job.lastEventOn)throw new Error("event precedes previous event");
  const next={...job,revision:job.revision+1,lastEventOn:on};
  if(event.kind==="schedule"){
    if(job.status!=="accepted"&&job.status!=="scheduled")throw new Error("cannot schedule");
    const serviceOn=date(event.serviceOn);
    if(serviceOn<on)throw new Error("service date precedes scheduling");
    return Object.freeze({...next,status:"scheduled",serviceOn,vehicleId:id(event.vehicleId)});
  }
  if(event.kind==="start"){
    if(job.status!=="scheduled"||!job.serviceOn||!job.vehicleId||on<job.serviceOn)throw new Error("cannot start");
    return Object.freeze({...next,status:"in-progress",startedOn:on});
  }
  if(event.kind==="complete"){
    if(job.status!=="in-progress"||!job.startedOn||on<job.startedOn)throw new Error("cannot complete");
    const a=event.actual;
    // Explicitly copy only the six measured fields; never retain untrusted extras.
    const actual=Object.freeze({
      revenueCents:integer(a.revenueCents,0,MAX_CENTS),fuelCents:integer(a.fuelCents,0,MAX_CENTS),
      tollParkingCents:integer(a.tollParkingCents,0,MAX_CENTS),otherDirectCents:integer(a.otherDirectCents,0,MAX_CENTS),
      totalMetres:integer(a.totalMetres,0,MAX_METRES),durationMinutes:integer(a.durationMinutes,1,MAX_MINUTES)});
    return Object.freeze({...next,status:"completed",actual,completedOn:on});
  }
  if(event.kind==="cancel"){
    // Work already underway may have expenses; require a distinct reviewed settlement flow later.
    if(job.status!=="accepted"&&job.status!=="scheduled")throw new Error("cannot cancel");
    const reason=typeof event.reason==="string"?event.reason.trim():"";
    if(!reason||reason.length>300||/[\r\n\u0000-\u001f]/.test(reason))throw new RangeError("invalid cancellation reason");
    return Object.freeze({...next,status:"cancelled",cancelledOn:on,reason});
  }
  throw new Error("unsupported transition");
}
export function summarizeCompletedJob(job:TransportJob){
  if(job.status!=="completed"||!job.actual)throw new Error("completed actuals required");
  const result=transportMargin(job.actual);
  return {...result,jobId:job.id,quoteId:job.quoteId,revision:job.revision,
    plannedRevenueCents:job.plannedRevenueCents,revenueVarianceCents:job.actual.revenueCents-job.plannedRevenueCents,
    plannedMetres:job.plannedMetres,distanceVarianceMetres:job.actual.totalMetres-job.plannedMetres,
    plannedMinutes:job.plannedMinutes,durationVarianceMinutes:job.actual.durationMinutes-job.plannedMinutes,
    basis:"recorded-direct-margin",paymentStatus:"not-tracked",reviewRequired:true};
}
