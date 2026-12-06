// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure, independent synthetic examples; never an authenticated approval or live audit.
import {prepareClientReview,evaluateReviewObservation} from "../crm/client-review-contract.ts";
import {appendReconciliationObservation,inspectReconciliationLab} from "../crm/reconciliation-lab.ts";
import {previewMailHandoff,type MailHandoffInput} from "../domain/mail-handoff.ts";
import {demoAgenda} from "./demo-agenda.ts";
export function demoReviews(){
 const input:Parameters<typeof prepareClientReview>[0]={change:{snapshot:{clientId:"DEMO-CLI-REV",revision:"a".repeat(64),values:{"Nombre o empresa":"Empresa ficticia","Sector":"Comercio","Municipio":"Barcelona","Notas":""}},changes:{Municipio:"Granollers"}},context:{workspaceId:"DEMO-REV",requesterId:"DEMO-REQUESTER",ownerId:"DEMO-OWNER"},createdAt:"2026-12-06T14:00:00.000Z",validMinutes:15,requestId:"DEMO-REV-001"};
 const pending=prepareClientReview(input);
 const observation={workspaceId:input.context.workspaceId,reviewerId:input.context.ownerId,surface:"owner-review-lab" as const,reviewFingerprint:pending.reviewFingerprint,decision:"accept-for-review" as const,observedAt:"2026-12-06T14:05:00.000Z"};
 const reviewed=evaluateReviewObservation(input,observation,input.change);
 const rejected=evaluateReviewObservation(input,{...observation,decision:"reject"},input.change);
 const reconciliationContext={workspaceId:"DEMO-AUDIT",requestId:"DEMO-AUDIT-001",reviewFingerprint:"a".repeat(64),beforeDigest:"b".repeat(64),afterDigest:"c".repeat(64)};
 type Journal=Parameters<typeof appendReconciliationObservation>[1];
 type Kind=Parameters<typeof appendReconciliationObservation>[2]["kind"];
 const add=(j:Journal,kind:Kind,on:string,observedDigest:string|null=null)=>appendReconciliationObservation(reconciliationContext,j,{kind,on,observedDigest},inspectReconciliationLab(reconciliationContext,j).head);
 const started=add([],"simulation-started","2026-12-06T14:01:00.000Z");
 const acknowledged=add(started,"simulation-acknowledged","2026-12-06T14:02:00.000Z");
 const uncertain=add(started,"simulation-uncertain","2026-12-06T14:02:00.000Z");
 const read=(digest:string)=>add(uncertain,"readback","2026-12-06T14:03:00.000Z",digest);
 const audits=[{label:"Acuse sin lectura posterior",journal:acknowledged},{label:"Resultado incierto",journal:uncertain},{label:"Lectura coincide con resultado previsto",journal:read(reconciliationContext.afterDigest)},{label:"Lectura coincide con estado anterior",journal:read(reconciliationContext.beforeDigest)},{label:"Lectura incompatible",journal:read("d".repeat(64))}].map(s=>({...s,result:inspectReconciliationLab(reconciliationContext,s.journal)}));
 const mailInput:MailHandoffInput={workspaceId:"DEMO-MAIL",clientId:"DEMO-CLI",contactId:"DEMO-CON",outreachId:"DEMO-OUT",opportunityId:"DEMO-OPP",purpose:"first-contact",recipient:"buyer@example.test",subject:"Transporte de prueba",body:"Propuesta ficticia.",evidenceUrl:"https://example.test/contact",channelReviewed:true,basisReviewed:true,doNotContact:false,suppression:"clear",priorContact:"none"};
 const mail=previewMailHandoff(mailInput),blockedMail=previewMailHandoff({...mailInput,suppression:"unknown"});
 const calendar=demoAgenda().scenarios[0]!.result;
 return {source:"synthetic-fixtures" as const,executable:false as const,pending,reviewed,rejected,audits,mail,blockedMail,calendar};
}
