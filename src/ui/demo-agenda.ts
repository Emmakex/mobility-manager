// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Fixed independent calendar scenarios, no real availability or event creation.
import {previewCalendarSlot,type CalendarPreviewInput} from "../domain/calendar-preview.ts";
export function demoAgenda(){
 const workspaceId="DEMO-AGENDA-001",asOf="2026-12-06T14:00:00.000Z";
 const snapshot:CalendarPreviewInput["snapshot"]={workspaceId,capturedAt:"2026-12-06T13:59:00.000Z",status:"complete-fixture",coverage:{startUtc:"2026-12-10T00:00:00.000Z",endUtc:"2026-12-11T00:00:00.000Z"},busy:[
  {id:"DEMO-BUSY-OP",resource:"operator",vehicleId:null,startUtc:"2026-12-10T10:00:00.000Z",endUtc:"2026-12-10T11:00:00.000Z"},
  {id:"DEMO-BUSY-VEH",resource:"vehicle",vehicleId:"DEMO-VEH-001",startUtc:"2026-12-10T14:00:00.000Z",endUtc:"2026-12-10T15:00:00.000Z"}]};
 const slot=(start:string,end:string)=>({startUtc:"2026-12-10T"+start+":00.000Z",endUtc:"2026-12-10T"+end+":00.000Z"});
 const make=(referenceId:string,kind:CalendarPreviewInput["kind"],vehicleId:string|null,start:string,end:string,snap=snapshot)=>previewCalendarSlot({workspaceId,referenceId,kind,vehicleId,slot:slot(start,end),asOf,minimumGapMinutes:30,snapshot:snap});
 const scenarios=[
  {label:"Servicio de transporte",result:make("DEMO-AGENDA-T","transport","DEMO-VEH-001","07:00","09:30")},
  {label:"Reunión comercial",result:make("DEMO-AGENDA-M","meeting",null,"09:30","10:30")},
  {label:"Entrega de vehículo",result:make("DEMO-AGENDA-D","delivery","DEMO-VEH-001","13:00","14:00")},
  {label:"Mantenimiento",result:make("DEMO-AGENDA-R","maintenance","DEMO-VEH-001","15:30","16:30")},
  {label:"Revisión de vencimiento documental",result:make("DEMO-AGENDA-V","deadline",null,"17:00","17:30",{...snapshot,status:"unknown"})},
  {label:"Consulta con datos antiguos",result:make("DEMO-AGENDA-S","meeting",null,"17:00","17:30",{...snapshot,capturedAt:"2026-12-06T13:50:00.000Z"})},
  {label:"Consulta fuera de cobertura",result:make("DEMO-AGENDA-C","meeting",null,"23:00","23:45")}
 ];
 return {source:"synthetic-fixtures" as const,executable:false as const,asOf,minimumGapMinutes:30,snapshot,scenarios,
  eligibleCount:scenarios.filter(s=>s.result.eligibleForLocalReview).length,blockedCount:scenarios.filter(s=>!s.result.eligibleForLocalReview).length};
}
