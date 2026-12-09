// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// 10C.1: pure client creation/rename review plans, never authorization or execution.
// Minimal projection uses the same fields as the established read-only client tool.
import {createHash} from "node:crypto";
import {z} from "zod";
import {RECORD_CAPACITY} from "./schema.ts";
const id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/);
const name=z.string().min(1).max(160).refine(v=>v.trim()===v&&v.trim().length>0&&!/[\u0000-\u001f\u007f-\u009f]/.test(v)&&!/^[\s\uFEFF]*[=+\-@]/.test(v));
const line=z.enum(["Transportes","Automoción","Ambas"]);
const state=z.enum(["Identificado","Cualificado","Activo","Inactivo"]);
const record=z.object({id,name,line,state}).strict();
const snapshot=z.object({source:z.literal("google-sheets"),asOf:z.string().datetime(),rows:z.array(record).max(RECORD_CAPACITY)}).strict();
const command=z.discriminatedUnion("operation",[
  z.object({operation:z.literal("create"),clientId:id,name,line}).strict(),
  z.object({operation:z.literal("rename"),clientId:id,name}).strict()
]);
const context=z.object({workspaceId:z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/),actorId:z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/),requestId:z.string().uuid(),createdAt:z.string().datetime(),expiresAt:z.string().datetime()}).strict();
const digest=(v:unknown)=>createHash("sha256").update(JSON.stringify(v),"utf8").digest("hex");
const normalized=(v:string)=>v.normalize("NFKC").toLocaleLowerCase("es-ES");
function buildPlan(rawContext:unknown,rawSnapshot:unknown,rawCommand:unknown,observedAt:string,initial:boolean){
  const c=context.parse(rawContext),s=snapshot.parse(rawSnapshot),op=command.parse(rawCommand);
  const duration=Date.parse(c.expiresAt)-Date.parse(c.createdAt);
  const observed=Date.parse(z.string().datetime().parse(observedAt));
  if(duration<60000||duration>900000||observed<Date.parse(c.createdAt)||observed>=Date.parse(c.expiresAt)||(initial&&observed!==Date.parse(c.createdAt))||Date.parse(s.asOf)>observed||observed-Date.parse(s.asOf)>60000)throw new RangeError("INVALID_REVIEW_WINDOW");
  const rows=s.rows.slice().sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  if(new Set(rows.map(r=>r.id)).size!==rows.length)throw new RangeError("DUPLICATE_CLIENT_ID");
  const existing=rows.find(r=>r.id===op.clientId);
  if(rows.some(r=>r.id!==op.clientId&&normalized(r.name)===normalized(op.name)))throw new RangeError("DUPLICATE_CLIENT_NAME");
  if(op.operation==="create"){
    if(existing)throw new RangeError("CLIENT_ALREADY_EXISTS");
    if(rows.length>=RECORD_CAPACITY)throw new RangeError("CAPACITY_REVIEW_REQUIRED");
  }else if(!existing||existing.name===op.name){
    throw new RangeError(existing?"NO_EFFECTIVE_CHANGE":"CLIENT_NOT_FOUND");
  }
  const changes:{field:string;before:string|null;after:string}[]=op.operation==="create"?[
    {field:"ID cliente",before:null,after:op.clientId},
    {field:"Nombre o empresa",before:null,after:op.name},
    {field:"Línea",before:null,after:op.line},
    {field:"Estado",before:null,after:"Identificado"}
  ]:[{field:"Nombre o empresa",before:existing!.name,after:op.name}];
  // No caller-supplied cell coordinates, notes, contacts, type, URLs, dates or formulas.
  // Source tag and actor labels are not authentication; a future trusted server must supply them.
  const payload={version:1,table:"Clientes",operation:op.operation,clientId:op.clientId,context:c,baseDigest:digest(rows),changes};
  return {...payload,fingerprint:digest(payload),requiresReview:true as const,status:"preview-only" as const,executable:false as const};
}
export function previewClientOperation(rawContext:unknown,rawSnapshot:unknown,rawCommand:unknown){
  return buildPlan(rawContext,rawSnapshot,rawCommand,context.parse(rawContext).createdAt,true);
}
export function compareClientOperation(rawContext:unknown,rawSnapshot:unknown,rawCommand:unknown,expected:string,checkedAt:string){
  if(!/^[a-f0-9]{64}$/.test(expected))throw new RangeError("INVALID_FINGERPRINT");
  const current=buildPlan(rawContext,rawSnapshot,rawCommand,checkedAt,false);
  return {matches:current.fingerprint===expected,fingerprint:current.fingerprint,executable:false as const};
}
