// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Authenticated browser review candidate; only wired into disposable HTTP fixtures.
// Production must supply the validated live grid reader and exclusive writer.
import {randomBytes,randomUUID,createHash} from "node:crypto";
import {z} from "zod";
import type {WebPrincipal} from "../auth/web-access.ts";
import {previewClientOperation} from "./client-operation-plan.ts";
import {clientGridSnapshot,prepareClientCellWrite} from "./client-cell-write.ts";
import {executeReviewedClientWrite,type ClientWritePorts} from "./client-write-executor.ts";
type LabPorts=Omit<ClientWritePorts,"currentOwner"> & {execute?:never};
type RestrictedPorts=Pick<ClientWritePorts,"journal"|"readGrid"|"now"> & {execute:(id:string,currentOwner:ClientWritePorts["currentOwner"])=>ReturnType<typeof executeReviewedClientWrite>};
type Ports=LabPorts|RestrictedPorts;
type Pending={owner:string;session:string;expires:number;review?:{id:string;fingerprint:string;before:string;after:string}};
const hash=(v:string)=>createHash("sha256").update(v).digest("hex");
const nonce=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const fields=z.discriminatedUnion("action",[
 z.object({action:z.literal("create"),csrf:nonce,name:z.string().min(1).max(160),line:z.enum(["Transportes","Automoción","Ambas"])}).strict(),
 z.object({action:z.literal("rename"),csrf:nonce,clientId:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/),name:z.string().min(1).max(160)}).strict(),
 z.object({action:z.literal("confirm"),csrf:nonce}).strict()
]);
export function parseClientReviewForm(raw:string){
 if(Buffer.byteLength(raw)>4096||/%(?![0-9a-f]{2})/i.test(raw))throw Error("FORM_INVALID");
 const q=new URLSearchParams(raw);
 if([...q.keys()].some(k=>q.getAll(k).length!==1))throw Error("FORM_DUPLICATE");
 return fields.parse(Object.fromEntries(q));
}
export class ClientReviewController{
 #pending=new Map<string,Pending>();#ports:Ports;
 constructor(ports:Ports){this.#ports=ports;}
 #now(){return (this.#ports.now??Date.now)();}
 #check(p:WebPrincipal|null,session:string): asserts p is WebPrincipal{
  if(!p||p.role!=="owner"||p.workspaceId!=="mobility-owner"||p.expiresAt<=this.#now()||!nonce.safeParse(session).success)throw Error("OWNER_REQUIRED");
 }
 #issue(p:WebPrincipal,session:string,review?:Pending["review"]){
  const now=this.#now();for(const [k,v] of this.#pending)if(v.expires<=now)this.#pending.delete(k);
  if(this.#pending.size>=100)throw Error("REVIEW_BUSY");
  const token=randomBytes(32).toString("base64url");
  this.#pending.set(hash(token),{owner:p.subject,session:hash(session),expires:now+300000,review});return token;
 }
 begin(p:WebPrincipal,session:string){this.#check(p,session);return this.#issue(p,session);}
 async submit(raw:string,session:string,currentOwner:()=>Promise<WebPrincipal|null>){
  const form=parseClientReviewForm(raw),p=await currentOwner();this.#check(p,session);
  const k=hash(form.csrf),pending=this.#pending.get(k);
  if(!pending||pending.owner!==p.subject||pending.session!==hash(session)||pending.expires<=this.#now()||Boolean(pending.review)!==(form.action==="confirm"))throw Error("REVIEW_INVALID");
  this.#pending.delete(k);
  if(form.action==="confirm"){
   const review=pending.review!;
   const stored=this.#ports.journal.read(review.id);
   if(stored.fingerprint!==review.fingerprint)throw Error("REVIEW_MISMATCH");
   this.#ports.journal.storeWriteApproval({kind:"owner-client-write-v1",requestId:review.id,fingerprint:review.fingerprint,gridBefore:review.before,gridAfter:review.after,workspaceId:p.workspaceId,reviewerId:p.subject,approvedAt:new Date(this.#now()).toISOString()});
   const outcome=await (this.#ports.execute?this.#ports.execute(review.id,currentOwner):executeReviewedClientWrite(review.id,{...this.#ports,currentOwner}));
   return {kind:"outcome" as const,outcome};
  }
  const grid=await this.#ports.readGrid(),again=await currentOwner();this.#check(again,session);
  if(again.subject!==p.subject)throw Error("OWNER_CHANGED");
  const now=this.#now(),at=new Date(now).toISOString();
  const command=form.action==="create"?{operation:"create",clientId:"CLI-"+randomUUID(),name:form.name,line:form.line}:{operation:"rename",clientId:form.clientId,name:form.name};
  const plan=previewClientOperation({workspaceId:p.workspaceId,actorId:p.subject,requestId:randomUUID(),createdAt:at,expiresAt:new Date(now+300000).toISOString()},clientGridSnapshot(grid),command);
  const prepared=prepareClientCellWrite(plan,grid,at);
  this.#ports.journal.store(plan);
  const csrf=this.#issue(again,session,{id:plan.context.requestId,fingerprint:plan.fingerprint,before:prepared.gridBefore,after:prepared.gridAfter});
  return {kind:"review" as const,plan,csrf};
 }
}
