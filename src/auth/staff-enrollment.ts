// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Staff enrollment coordinator; production worker, custody and identity permissions are separate gates.
import {z} from "zod";
import {randomBytes,randomUUID,createHash} from "node:crypto";
import type {WebPrincipal} from "./web-access.ts";
export const staffRole=z.enum(["admin","commercial","operator","driver","accounting","reader"]);
export type StaffRole=z.infer<typeof staffRole>;
const name=z.string().trim().min(1).max(80).refine(v=>!/[\u0000-\u001f\u007f-\u009f]/.test(v));
export const enrollment=z.object({firstName:name,lastName:name,email:z.string().trim().max(254).email().transform(v=>v.toLowerCase()),role:staffRole}).strict();
export type StaffEnrollment=z.infer<typeof enrollment>;
const uuid=z.string().uuid();
const challenge=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const hash=(v:string)=>createHash("sha256").update(v).digest("hex");
export type StaffMember={subject:string;role:StaffRole;enabled:boolean};
export type EnrollmentPorts={
 // Exclusive private worker lock; not a public API.
 exclusive:<T>(fn:()=>Promise<T>)=>Promise<T>;
 // Must reject duplicate username/email and create disabled, with only UPDATE_PASSWORD and CONFIGURE_TOTP.
 createDisabled:(input:StaffEnrollment,password:string)=>Promise<string>;
 // Must persist a new membership atomically, never replace owner or existing subject.
 addMembership:(member:StaffMember)=>Promise<void>;
 // Must target only the just-created, verified identity.
 enableNew:(subject:string,input:StaffEnrollment)=>Promise<void>;
 // Durable audit; no temporary password.
 audit:(event:{requestId:string;actor:string;subject?:string;emailSha256:string;role:StaffRole;stage:"intent"|"disabled-created"|"membership-added"|"enabled"|"review-required"})=>Promise<void>;
 now?:()=>number;
};
type Pending={owner:string;session:string;expires:number;input?:StaffEnrollment;requestId?:string};
export class StaffEnrollmentController{
 #owner:string;#ports:EnrollmentPorts;#pending=new Map<string,Pending>();
 constructor(owner:string,ports:EnrollmentPorts){this.#owner=uuid.parse(owner);this.#ports=ports;}
 #now(){return (this.#ports.now??Date.now)();}
 #check(p:WebPrincipal|null,session:string):asserts p is WebPrincipal{
  if(!p||p.subject!==this.#owner||p.workspaceId!=="mobility-owner"||p.role!=="owner"||p.expiresAt<=this.#now()||!challenge.safeParse(session).success)throw Error("USER_OWNER_REQUIRED");
 }
 #issue(p:WebPrincipal,session:string,details?:{input:StaffEnrollment;requestId:string}){
  const n=this.#now();for(const [k,v] of this.#pending)if(v.expires<=n)this.#pending.delete(k);
  if(this.#pending.size>=100)throw Error("USER_REVIEW_BUSY");
  const csrf=randomBytes(32).toString("base64url");
  this.#pending.set(hash(csrf),{owner:p.subject,session:hash(session),expires:n+300000,...details});return csrf;
 }
 begin(p:WebPrincipal,session:string){this.#check(p,session);return this.#issue(p,session);}
 async submit(raw:string,session:string,currentOwner:()=>Promise<WebPrincipal|null>){
  if(Buffer.byteLength(raw)>4096||/%(?![0-9a-f]{2})/i.test(raw))throw Error("USER_FORM_INVALID");
  const q=new URLSearchParams(raw);if([...q.keys()].some(k=>q.getAll(k).length!==1))throw Error("USER_FORM_DUPLICATE");
  const form=z.discriminatedUnion("action",[enrollment.extend({action:z.literal("create"),csrf:challenge}),z.object({action:z.literal("confirm"),csrf:challenge}).strict()]).parse(Object.fromEntries(q));
  const owner=await currentOwner();this.#check(owner,session);
  const k=hash(form.csrf),pending=this.#pending.get(k);
  if(!pending||pending.owner!==owner.subject||pending.session!==hash(session)||pending.expires<=this.#now()||Boolean(pending.input)!==(form.action==="confirm"))throw Error("USER_REVIEW_INVALID");
  this.#pending.delete(k);
  if(form.action==="create"){
   const input=enrollment.parse({firstName:form.firstName,lastName:form.lastName,email:form.email,role:form.role});
   return {kind:"review" as const,input,csrf:this.#issue(owner,session,{input,requestId:randomUUID()})};
  }
  const input=pending.input!,requestId=pending.requestId!;
  return this.#ports.exclusive(async()=>{
   this.#check(await currentOwner(),session);
   if(pending.expires<=this.#now())throw Error("USER_REVIEW_EXPIRED");
   // Password only exists in process memory and the owner-only successful response.
   const password=randomBytes(24).toString("base64url")+"!Aa7";
   let subject:string|undefined;
   const audit=(stage:Parameters<EnrollmentPorts["audit"]>[0]["stage"])=>this.#ports.audit({requestId,actor:owner.subject,subject,emailSha256:hash(input.email),role:input.role,stage});
   await audit("intent");
   try{
    subject=uuid.parse(await this.#ports.createDisabled(input,password));
    if(subject===this.#owner)throw Error("USER_OWNER_IMMUTABLE");
    await audit("disabled-created");
    await this.#ports.addMembership({subject,role:input.role,enabled:true});
    await audit("membership-added");
    // Fresh authority before the only enable call. No automatic retries or delete-by-name.
    this.#check(await currentOwner(),session);
    await this.#ports.enableNew(subject,input);
    await audit("enabled");
    return {kind:"created" as const,subject,input,password,requestId};
   }catch{
    await audit("review-required").catch(()=>{});
    return {kind:"review-required" as const,requestId};
   }
  });
 }
}
