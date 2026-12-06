// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure planning readiness checks. Not a legal clearance, inspection or reservation.
export type FleetVehicle=Readonly<{
  id:string;status:"available"|"maintenance"|"out-of-service";
  grossMassKg:number;verifiedPayloadKg:number|null;odometerKm:number;
  inspectionValidThrough:string|null;insuranceValidThrough:string|null;
  maintenanceDueOn:string|null;maintenanceDueKm:number|null;
}>;
export type FleetReservation=Readonly<{
  jobId:string;vehicleId:string;from:string;through:string;status:"scheduled"|"in-progress"|"completed"|"cancelled";
}>;
export type FleetRequest=Readonly<{
  jobId:string;from:string;through:string;plannedDistanceMetres:number;loadKg:number;
  driverMassLimitKg:number;alertDays:number;alertKm:number;
}>;
function integer(v:number,min:number,max:number,name:string){
  if(!Number.isSafeInteger(v)||v<min||v>max)throw new RangeError(name+" outside permitted range");
  return v;
}
function id(v:string){
  if(typeof v!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v))throw new RangeError("invalid identifier");
  return v;
}
function day(s:string){
  if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<"2000-01-01"||s>"2099-12-31")throw new RangeError("invalid date");
  const t=Date.parse(s+"T00:00:00Z");
  if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==s)throw new RangeError("invalid date");
  return t/86400000;
}
function checkVehicle(v:FleetVehicle){
  id(v.id);
  if(!["available","maintenance","out-of-service"].includes(v.status))throw new RangeError("invalid vehicle status");
  integer(v.grossMassKg,1,100000,"grossMassKg");
  if(v.verifiedPayloadKg!==null)integer(v.verifiedPayloadKg,0,v.grossMassKg,"verifiedPayloadKg");
  integer(v.odometerKm,0,10000000,"odometerKm");
  for(const d of [v.inspectionValidThrough,v.insuranceValidThrough,v.maintenanceDueOn])if(d!==null)day(d);
  if(v.maintenanceDueKm!==null)integer(v.maintenanceDueKm,0,10000000,"maintenanceDueKm");
}
export function assessFleetReadiness(v:FleetVehicle,x:FleetRequest,reservations:readonly FleetReservation[]){
  checkVehicle(v);id(x.jobId);
  const from=day(x.from),through=day(x.through);
  if(through<from)throw new RangeError("invalid service interval");
  const distance=integer(x.plannedDistanceMetres,0,10000000,"plannedDistanceMetres");
  const load=integer(x.loadKg,0,100000,"loadKg");
  const limit=integer(x.driverMassLimitKg,1,100000,"driverMassLimitKg");
  const alertDays=integer(x.alertDays,0,365,"alertDays"),alertKm=integer(x.alertKm,0,100000,"alertKm");
  if(!Array.isArray(reservations)||reservations.length>5000)throw new RangeError("invalid reservations snapshot");
  const projectedKm=v.odometerKm+Math.ceil(distance/1000);
  const blockers:string[]=[],warnings:string[]=[];
  if(v.status!=="available")blockers.push("vehicle-unavailable");
  if(v.grossMassKg>limit)blockers.push("driver-mass-limit-exceeded");
  if(v.verifiedPayloadKg===null)blockers.push("payload-unknown");
  else if(load>v.verifiedPayloadKg)blockers.push("payload-exceeded");
  for(const [name,value] of [["inspection",v.inspectionValidThrough],["insurance",v.insuranceValidThrough]] as const){
    if(value===null)blockers.push(name+"-unknown");
    else if(day(value)<through)blockers.push(name+"-expires-before-service-end");
    else if(day(value)-through<=alertDays)warnings.push(name+"-renewal-soon");
  }
  if(v.maintenanceDueOn===null&&v.maintenanceDueKm===null)blockers.push("maintenance-schedule-unknown");
  if(v.maintenanceDueOn!==null){
    const remaining=day(v.maintenanceDueOn)-through;
    if(remaining<=0)blockers.push("maintenance-date-due");
    else if(remaining<=alertDays)warnings.push("maintenance-date-soon");
  }
  if(v.maintenanceDueKm!==null){
    const remaining=v.maintenanceDueKm-projectedKm;
    if(remaining<=0)blockers.push("maintenance-distance-due");
    else if(remaining<=alertKm)warnings.push("maintenance-distance-soon");
  }
  const conflicts:string[]=[];
  const seen=new Set<string>();
  for(const r of reservations){
    id(r.jobId);id(r.vehicleId);
    const start=day(r.from),end=day(r.through);
    if(start>end||!["scheduled","in-progress","completed","cancelled"].includes(r.status)||seen.has(r.jobId))throw new RangeError("invalid or duplicate reservation");
    seen.add(r.jobId);
    if(r.jobId!==x.jobId&&r.vehicleId===v.id&&["scheduled","in-progress"].includes(r.status)&&start<=through&&end>=from)conflicts.push(r.jobId);
  }
  if(conflicts.length)blockers.push("reservation-conflict");
  return {vehicleId:v.id,jobId:x.jobId,from:x.from,through:x.through,projectedOdometerKm:projectedKm,
    payloadHeadroomKg:v.verifiedPayloadKg===null?null:v.verifiedPayloadKg-load,
    conflictingJobIds:conflicts.sort(),blockers,warnings,readyForPlanning:blockers.length===0,
    requiresOwnerReview:true,legalClearance:false,
    basis:"provided-records-only",excludes:["driver licence verification","route restrictions","insurance coverage terms","vehicle condition","actual axle loads","concurrent reservation changes"]};
}
