// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Dedicated staff-only composition, no production entrypoint or credential discovery.
import {createOwnerSessionResolver} from "./owner-session-ipc.ts";
import {StaffEnrollmentController,type EnrollmentPorts} from "./staff-enrollment.ts";
import {createStaffEnrollmentWorker} from "./staff-enrollment-ipc.ts";
export function createRestrictedStaffEnrollmentWorker(o:{
 ownerSubject:string;ownerSocketPath?:string;ports:EnrollmentPorts;
}){
 const resolveOwner=createOwnerSessionResolver({
  ownerSubject:o.ownerSubject,socketPath:o.ownerSocketPath,now:o.ports.now
 });
 const controller=new StaffEnrollmentController(o.ownerSubject,o.ports);
 return createStaffEnrollmentWorker({controller,resolveOwner,now:o.ports.now});
}
