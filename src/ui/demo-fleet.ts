// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Independent fictional vehicle and maintenance snapshots, no live operational clearance.
import {assessFleetReadiness,type FleetVehicle,type FleetRequest,type FleetReservation} from "../domain/fleet.ts";
import {summarizeMaintenance,type MaintenanceRecord,type MaintenancePeriod} from "../domain/fleet-maintenance.ts";
export function demoFleet(){
 const vehicle:FleetVehicle={id:"DEMO-FLEET-001",status:"available",grossMassKg:3500,verifiedPayloadKg:950,odometerKm:150000,
  inspectionValidThrough:"2027-01-05",insuranceValidThrough:"2027-05-01",maintenanceDueOn:"2027-02-01",maintenanceDueKm:155000};
 const request:FleetRequest={jobId:"DEMO-JOB-001",from:"2026-12-12",through:"2026-12-12",plannedDistanceMetres:110000,loadKg:600,
  driverMassLimitKg:3500,alertDays:30,alertKm:1000};
 const reservation:FleetReservation={jobId:"DEMO-JOB-002",vehicleId:vehicle.id,from:"2026-12-11",through:"2026-12-12",status:"scheduled"};
 const scenarios=[
  {label:"Servicio de referencia",result:assessFleetReadiness(vehicle,request,[])},
  {label:"Exceso de carga",result:assessFleetReadiness(vehicle,{...request,loadKg:1000},[])},
  {label:"Reserva incompatible",result:assessFleetReadiness(vehicle,request,[reservation])},
  {label:"Documentación desconocida",result:assessFleetReadiness({...vehicle,insuranceValidThrough:null},request,[])},
  {label:"Mantenimiento alcanzado",result:assessFleetReadiness({...vehicle,maintenanceDueKm:150110},request,[])}
 ];
 // Separate historic sample; not an update to the vehicle's current odometer.
 const period:MaintenancePeriod={vehicleId:"DEMO-HISTORY-001",from:"2026-11-01",through:"2026-11-30",openingKm:146000,closingKm:150000,reserveCentsPerKm:8};
 const records:MaintenanceRecord[]=[
  {id:"DEMO-MAN-001",vehicleId:period.vehicleId,on:"2026-11-05",odometerKm:146500,category:"preventive",status:"completed",costCents:18000,nextDueOn:null,nextDueKm:null},
  {id:"DEMO-MAN-002",vehicleId:period.vehicleId,on:"2026-11-20",odometerKm:149000,category:"repair",status:"completed",costCents:24000,nextDueOn:null,nextDueKm:null},
  {id:"DEMO-MAN-003",vehicleId:period.vehicleId,on:"2026-11-30",odometerKm:150000,category:"tyres",status:"planned",costCents:30000,nextDueOn:null,nextDueKm:null}
 ];
 return {source:"synthetic-fixtures" as const,vehicle,request,scenarios,records,maintenance:summarizeMaintenance(period,records),executable:false as const};
}
