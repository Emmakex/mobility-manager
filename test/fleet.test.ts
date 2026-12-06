import test from "node:test";
import assert from "node:assert/strict";
import {assessFleetReadiness,type FleetVehicle,type FleetRequest,type FleetReservation} from "../src/domain/fleet.ts";
const v:FleetVehicle={id:"VEH-001",status:"available",grossMassKg:3500,verifiedPayloadKg:950,odometerKm:150000,
 inspectionValidThrough:"2027-01-20",insuranceValidThrough:"2027-05-01",maintenanceDueOn:"2027-02-01",maintenanceDueKm:155000};
const q:FleetRequest={jobId:"OP-001",from:"2026-12-12",through:"2026-12-12",plannedDistanceMetres:110000,loadKg:600,
 driverMassLimitKg:3500,alertDays:30,alertKm:1000};
const r:FleetReservation={jobId:"OP-002",vehicleId:v.id,from:"2026-12-11",through:"2026-12-12",status:"scheduled"};
test("valid planning snapshot projects odometer and payload headroom without legal clearance",()=>{
 const a=assessFleetReadiness(v,q,[]);
 assert.equal(a.readyForPlanning,true);assert.equal(a.projectedOdometerKm,150110);
 assert.equal(a.payloadHeadroomKg,350);assert.equal(a.legalClearance,false);assert.equal(a.requiresOwnerReview,true);
});
test("blocks unavailable vehicle, excessive mass and unknown or exceeded payload",()=>{
 const a=assessFleetReadiness({...v,status:"maintenance",grossMassKg:4000,verifiedPayloadKg:500},q,[]);
 assert.deepEqual(a.blockers,["vehicle-unavailable","driver-mass-limit-exceeded","payload-exceeded"]);
 assert.ok(assessFleetReadiness({...v,verifiedPayloadKg:null},q,[]).blockers.includes("payload-unknown"));
});
test("checks entire service period and flags document renewals",()=>{
 const a=assessFleetReadiness({...v,inspectionValidThrough:"2026-12-12",insuranceValidThrough:null},{...q,through:"2026-12-13"},[]);
 assert.deepEqual(a.blockers,["inspection-expires-before-service-end","insurance-unknown"]);
 const b=assessFleetReadiness({...v,inspectionValidThrough:q.through},q,[]);
 assert.equal(b.readyForPlanning,true);assert.ok(b.warnings.includes("inspection-renewal-soon"));
});
test("blocks maintenance due by end date or projected mileage, including exact threshold",()=>{
 const a=assessFleetReadiness({...v,maintenanceDueOn:q.through,maintenanceDueKm:150110},q,[]);
 assert.deepEqual(a.blockers,["maintenance-date-due","maintenance-distance-due"]);
 assert.ok(assessFleetReadiness({...v,maintenanceDueOn:null,maintenanceDueKm:null},q,[]).blockers.includes("maintenance-schedule-unknown"));
 assert.ok(assessFleetReadiness({...v,maintenanceDueKm:150200},q,[]).warnings.includes("maintenance-distance-soon"));
});
test("conservative inclusive day conflicts exclude same job and inactive reservations",()=>{
 const a=assessFleetReadiness(v,q,[r,{...r,jobId:"OP-003",status:"cancelled"},{...r,jobId:q.jobId}]);
 assert.deepEqual(a.conflictingJobIds,["OP-002"]);assert.equal(a.readyForPlanning,false);
 assert.equal(assessFleetReadiness(v,q,[{...r,through:"2026-12-11"}]).readyForPlanning,true);
 assert.equal(assessFleetReadiness(v,q,[{...r,vehicleId:"VEH-002"}]).readyForPlanning,true);
});
test("rejects malformed, contradictory or duplicated snapshots",()=>{
 for(const patch of [{from:"2026-02-30"},{through:"2026-12-11"},{loadKg:-1},{plannedDistanceMetres:NaN},{driverMassLimitKg:0},{alertKm:1.5}]){
   assert.throws(()=>assessFleetReadiness(v,{...q,...patch},[]),RangeError);
 }
 assert.throws(()=>assessFleetReadiness({...v,verifiedPayloadKg:4000},q,[]),RangeError);
 assert.throws(()=>assessFleetReadiness(v,q,[r,r]),RangeError);
});
