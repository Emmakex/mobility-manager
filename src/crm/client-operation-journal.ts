// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// 10C.2 candidate. Encrypted immutable local journal; no remote auth or writer.
// Only trusted application code may supply identity, clock and snapshot callbacks.
import {constants,openSync,closeSync,readSync,writeFileSync,fsyncSync,fstatSync,lstatSync,linkSync,unlinkSync,realpathSync,readdirSync} from "node:fs";
import {join,isAbsolute} from "node:path";
import {randomUUID,randomBytes,createCipheriv,createDecipheriv,createHash} from "node:crypto";
import {z} from "zod";
import {compareClientOperation,type previewClientOperation} from "./client-operation-plan.ts";
const MAX=32768;
type Plan=ReturnType<typeof previewClientOperation>;
const uuid=z.string().uuid();
const fingerprint=z.string().regex(/^[a-f0-9]{64}$/);
const identity=z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);
const literal=z.string().min(1).max(160).refine(v=>v.trim()===v&&!/[\u0000-\u001f\u007f-\u009f]/.test(v)&&!/^[\s\uFEFF]*[=+\-@]/.test(v));
const line=z.enum(["Transportes","Automoción","Ambas"]);
const id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/);
const date=z.string().datetime();
const context=z.object({workspaceId:identity,actorId:identity,requestId:uuid,createdAt:date,expiresAt:date}).strict();
const change=z.object({field:z.enum(["ID cliente","Nombre o empresa","Línea","Estado"]),before:z.string().nullable(),after:z.string()}).strict();
const planSchema=z.object({version:z.literal(1),table:z.literal("Clientes"),operation:z.enum(["create","rename"]),clientId:id,context,baseDigest:fingerprint,changes:z.array(change).min(1).max(4),fingerprint,requiresReview:z.literal(true),status:z.literal("preview-only"),executable:z.literal(false)}).strict();
const reviewSchema=z.object({requestId:uuid,fingerprint,workspaceId:identity,reviewerId:identity,decision:z.enum(["approve-in-lab","reject"]),at:date,executable:z.literal(false)}).strict();
const claimSchema=z.object({requestId:uuid,fingerprint,workspaceId:identity,reviewerId:identity,claimedAt:date,executable:z.literal(false)}).strict();
const writeApprovalSchema=z.object({kind:z.literal("owner-client-write-v1"),requestId:uuid,fingerprint,gridBefore:fingerprint,gridAfter:fingerprint,workspaceId:z.literal("mobility-owner"),reviewerId:uuid,approvedAt:date}).strict();
export type ClientWriteApproval=z.infer<typeof writeApprovalSchema>;
const writeIntentSchema=z.object({requestId:uuid,fingerprint,workspaceId:identity,reviewerId:identity,gridBefore:fingerprint,gridAfter:fingerprint,at:date}).strict();
const writeOutcomeSchema=z.object({requestId:uuid,fingerprint,transport:z.enum(["acknowledged","uncertain"]),observation:z.enum(["expected-state-observed","prior-state-observed","conflict","unavailable"]),at:date}).strict();
export type ClientWriteIntent=z.infer<typeof writeIntentSchema>;
export type ClientWriteOutcome=z.infer<typeof writeOutcomeSchema>;
type Review=z.infer<typeof reviewSchema>;
type Claim=z.infer<typeof claimSchema>;
type Authority={workspaceId:string;ownerId:string};
type Observation={requestId:string;fingerprint:string;decision:"approve-in-lab"|"reject"};
const hash=(v:unknown)=>createHash("sha256").update(JSON.stringify(v),"utf8").digest("hex");
function parsePlan(v:unknown){
 const p=planSchema.parse(v);
 const payload={version:p.version,table:p.table,operation:p.operation,clientId:p.clientId,context:p.context,baseDigest:p.baseDigest,changes:p.changes};
 if(hash(payload)!==p.fingerprint)throw Error("PLAN_INTEGRITY");
 const life=Date.parse(p.context.expiresAt)-Date.parse(p.context.createdAt);
 if(life<60000||life>900000)throw Error("INVALID_REVIEW_WINDOW");
 const c=p.changes;
 if(p.operation==="create"){
   if(c.length!==4||c.some((x,i)=>x.field!==["ID cliente","Nombre o empresa","Línea","Estado"][i]||x.before!==null)||c[0].after!==p.clientId||c[3].after!=="Identificado")throw Error("INVALID_PLAN");
   literal.parse(c[1].after);line.parse(c[2].after);
 }else{
   if(c.length!==1||c[0].field!=="Nombre o empresa"||c[0].before===null||c[0].before===c[0].after)throw Error("INVALID_PLAN");
   literal.parse(c[0].before);literal.parse(c[0].after);
 }
 return p;
}
function command(p:ReturnType<typeof parsePlan>){
 return p.operation==="create"?{operation:"create",clientId:p.clientId,name:p.changes[1].after,line:p.changes[2].after}:{operation:"rename",clientId:p.clientId,name:p.changes[0].after};
}
function instant(value:string){return Date.parse(date.parse(value));}
function within(p:ReturnType<typeof parsePlan>,at:string){
 if(instant(at)<instant(p.context.createdAt)||instant(at)>=instant(p.context.expiresAt))throw Error("REVIEW_EXPIRED");
}
function checkAuthority(p:ReturnType<typeof parsePlan>,a:Authority){
 identity.parse(a.ownerId);identity.parse(a.workspaceId);
 if(a.workspaceId!==p.context.workspaceId||a.ownerId!==p.context.actorId)throw Error("REVIEW_CONTEXT_MISMATCH");
}
function recheck(p:ReturnType<typeof parsePlan>,snapshot:unknown,at:string){
 within(p,at);
 if(!compareClientOperation(p.context,snapshot,command(p),p.fingerprint,at).matches)throw Error("STALE_PLAN");
}
export class ClientOperationJournal{
 #root:string;#key:Buffer;
 constructor(root:string,key:Uint8Array){
   if(!isAbsolute(root)||realpathSync(root)!==root)throw Error("PRIVATE_DIRECTORY_REQUIRED");
   const st=lstatSync(root);
   if(!st.isDirectory()||st.uid!==process.getuid?.()||(st.mode&0o777)!==0o700||key.byteLength!==32)throw Error("PRIVATE_JOURNAL_REQUIRED");
   this.#root=root;this.#key=Buffer.from(key);
 }
 #name(requestId:string,kind:"plan"|"review"|"claim"|"write-approval"|"write-intent"|"write-outcome"){return uuid.parse(requestId)+"."+kind;}
 #sync(){
   const fd=openSync(this.#root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
   try{fsyncSync(fd);}finally{closeSync(fd);}
 }
 #seal(name:string,value:unknown){
   const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",this.#key,iv);
   cipher.setAAD(Buffer.from("mobility-client-journal-v1:"+name));
   const data=Buffer.concat([cipher.update(JSON.stringify(value),"utf8"),cipher.final()]);
   const raw=Buffer.concat([iv,cipher.getAuthTag(),data]);
   if(raw.length>MAX)throw Error("JOURNAL_LIMIT");
   return raw;
 }
 #read(name:string){
   const fd=openSync(join(this.#root,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
   try{
     const st=fstatSync(fd);
     if(!st.isFile()||st.uid!==process.getuid?.()||(st.mode&0o777)!==0o600||st.size<29||st.size>MAX)throw Error("JOURNAL_CUSTODY");
     const raw=Buffer.alloc(MAX+1);let n=0;
     while(n<raw.length){const count=readSync(fd,raw,n,raw.length-n,null);if(!count)break;n+=count;}
     if(n!==st.size||n>MAX)throw Error("JOURNAL_SIZE");
     const d=createDecipheriv("aes-256-gcm",this.#key,raw.subarray(0,12));
     d.setAAD(Buffer.from("mobility-client-journal-v1:"+name));d.setAuthTag(raw.subarray(12,28));
     return JSON.parse(Buffer.concat([d.update(raw.subarray(28,n)),d.final()]).toString("utf8")) as unknown;
   }finally{closeSync(fd);}
 }
 #append(name:string,value:unknown){
   const raw=this.#seal(name,value),temp=join(this.#root,".pending-"+randomUUID());
   const fd=openSync(temp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
   try{
     try{writeFileSync(fd,raw);fsyncSync(fd);}finally{closeSync(fd);}
     try{linkSync(temp,join(this.#root,name));}
     catch(e){if((e as NodeJS.ErrnoException).code==="EEXIST")throw Error("JOURNAL_ALREADY_RECORDED");throw e;}
     this.#sync();
   }finally{unlinkSync(temp);this.#sync();}
 }
 store(plan:Plan){
   const p=parsePlan(plan);this.#append(this.#name(p.context.requestId,"plan"),p);return p;
 }
 read(requestId:string){
   const p=parsePlan(this.#read(this.#name(requestId,"plan")));
   if(p.context.requestId!==requestId)throw Error("PLAN_CONTEXT_MISMATCH");
   return p;
 }
 // Lab-only observation. This method does not authenticate a browser, user or MCP caller.
 // Production must supply an independent owner-review process; never expose this directly as a tool.
 observeInLab(observation:Observation,authority:Authority,snapshot:unknown,at:string):Review{
   const p=this.read(observation.requestId);checkAuthority(p,authority);within(p,at);
   if(observation.fingerprint!==p.fingerprint)throw Error("REVIEW_FINGERPRINT_MISMATCH");
   if(observation.decision==="approve-in-lab")recheck(p,snapshot,at);
   const v=reviewSchema.parse({requestId:p.context.requestId,fingerprint:p.fingerprint,workspaceId:authority.workspaceId,reviewerId:authority.ownerId,decision:observation.decision,at,executable:false});
   this.#append(this.#name(v.requestId,"review"),v);return v;
 }
 claimInLab(requestId:string,authority:Authority,snapshot:unknown,at:string):Claim{
   const p=this.read(requestId);checkAuthority(p,authority);recheck(p,snapshot,at);
   const review=reviewSchema.parse(this.#read(this.#name(requestId,"review")));
   if(review.requestId!==requestId||review.fingerprint!==p.fingerprint||review.workspaceId!==authority.workspaceId||review.reviewerId!==authority.ownerId||review.decision!=="approve-in-lab")throw Error("REVIEW_NOT_ACCEPTED");
   within(p,review.at);if(instant(at)<instant(review.at))throw Error("INVALID_CLAIM_TIME");
   const v=claimSchema.parse({requestId,fingerprint:p.fingerprint,workspaceId:authority.workspaceId,reviewerId:authority.ownerId,claimedAt:at,executable:false});
   this.#append(this.#name(requestId,"claim"),v);return v;
 }
 // Internal production-candidate records, distinct from lab review/claim files.
 // Caller must establish real authorization and exclusive writer custody.
 storeWriteApproval(input:ClientWriteApproval){
   const v=writeApprovalSchema.parse(input),p=this.read(v.requestId);
   checkAuthority(p,{workspaceId:v.workspaceId,ownerId:v.reviewerId});within(p,v.approvedAt);
   if(p.fingerprint!==v.fingerprint||v.gridBefore===v.gridAfter)throw Error("WRITE_APPROVAL_MISMATCH");
   this.#append(this.#name(v.requestId,"write-approval"),v);return v;
 }
 readWriteApproval(requestId:string){
   const v=writeApprovalSchema.parse(this.#read(this.#name(requestId,"write-approval")));
   if(v.requestId!==requestId)throw Error("WRITE_APPROVAL_MISMATCH");
   return v;
 }
 reserveWriteIntent(input:ClientWriteIntent){
   const v=writeIntentSchema.parse(input),p=this.read(v.requestId);
   checkAuthority(p,{workspaceId:v.workspaceId,ownerId:v.reviewerId});within(p,v.at);
   const a=this.readWriteApproval(v.requestId);
   if(p.fingerprint!==v.fingerprint||v.gridBefore===v.gridAfter||a.fingerprint!==v.fingerprint||a.workspaceId!==v.workspaceId||a.reviewerId!==v.reviewerId||a.gridBefore!==v.gridBefore||a.gridAfter!==v.gridAfter||instant(a.approvedAt)>instant(v.at))throw Error("WRITE_INTENT_MISMATCH");
   this.#append(this.#name(v.requestId,"write-intent"),v);return v;
 }
 recordWriteOutcome(input:ClientWriteOutcome){
   const v=writeOutcomeSchema.parse(input);
   const intent=writeIntentSchema.parse(this.#read(this.#name(v.requestId,"write-intent")));
   if(intent.requestId!==v.requestId||intent.fingerprint!==v.fingerprint||instant(v.at)<instant(intent.at))throw Error("WRITE_OUTCOME_MISMATCH");
   this.#append(this.#name(v.requestId,"write-outcome"),v);return v;
 }
 readWriteOutcome(requestId:string){
   const v=writeOutcomeSchema.parse(this.#read(this.#name(requestId,"write-outcome")));
   if(v.requestId!==requestId)throw Error("WRITE_OUTCOME_MISMATCH");
   return v;
 }

 // Owner-operated offline audit only. Requires a genuinely isolated, quiescent
 // snapshot; never call from the web or MCP. Does not authorize recovery.
 auditQuiescent(){
   try{
     const root=lstatSync(this.#root);
     if(realpathSync(this.#root)!==this.#root||!root.isDirectory()||root.uid!==process.getuid?.()||(root.mode&0o777)!==0o700)throw Error();
     const names=readdirSync(this.#root).sort();
     if(names.length>100000)throw Error();
     const groups=new Map<string,Set<string>>();
     const signatures=new Map<string,string>();
     const signature=(s:ReturnType<typeof lstatSync>)=>[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs,s.mode,s.uid,s.nlink].join(":");
     for(const name of names){
       const m=/^([0-9a-fA-F-]{36})\.(plan|review|claim|write-approval|write-intent|write-outcome)$/.exec(name);
       if(!m)throw Error();
       const id=uuid.parse(m[1]),kind=m[2];
       const s=lstatSync(join(this.#root,name));
       if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid?.()||(s.mode&0o777)!==0o600||s.size<29||s.size>MAX)throw Error();
       signatures.set(name,signature(s));
       const g=groups.get(id)??new Set<string>();g.add(kind);groups.set(id,g);
     }
     let intents=0,unresolved=0,reviewRequired=0,expectedObserved=0;
     for(const [id,kinds] of groups){
       if(!kinds.has("plan")||(kinds.has("claim")&&!kinds.has("review"))||(kinds.has("write-intent")&&!kinds.has("write-approval"))||(kinds.has("write-outcome")&&!kinds.has("write-intent")))throw Error();
       const p=this.read(id);
       const match=(v:{requestId:string;fingerprint:string;workspaceId:string;reviewerId:string},at:string)=>{
         checkAuthority(p,{workspaceId:v.workspaceId,ownerId:v.reviewerId});within(p,at);
         if(v.requestId!==id||v.fingerprint!==p.fingerprint)throw Error();
       };
       if(kinds.has("review")){
         const v=reviewSchema.parse(this.#read(this.#name(id,"review")));match(v,v.at);
         if(kinds.has("claim")){
           const c=claimSchema.parse(this.#read(this.#name(id,"claim")));match(c,c.claimedAt);
           if(v.decision!=="approve-in-lab"||instant(c.claimedAt)<instant(v.at))throw Error();
         }
       }
       if(kinds.has("write-approval")){
         const a=this.readWriteApproval(id);match(a,a.approvedAt);
         if(a.gridBefore===a.gridAfter)throw Error();
         if(kinds.has("write-intent")){
           intents++;
           const i=writeIntentSchema.parse(this.#read(this.#name(id,"write-intent")));match(i,i.at);
           if(i.gridBefore!==a.gridBefore||i.gridAfter!==a.gridAfter||instant(i.at)<instant(a.approvedAt))throw Error();
           if(!kinds.has("write-outcome")){unresolved++;reviewRequired++;}
           else{
             const o=this.readWriteOutcome(id);
             if(o.fingerprint!==i.fingerprint||instant(o.at)<instant(i.at))throw Error();
             if(o.observation==="expected-state-observed")expectedObserved++;
             if(o.transport!=="acknowledged"||o.observation!=="expected-state-observed")reviewRequired++;
           }
         }
       }
     }
     if(JSON.stringify(names)!==JSON.stringify(readdirSync(this.#root).sort())||signature(root)!==signature(lstatSync(this.#root)))throw Error();
     for(const [name,s] of signatures)if(signature(lstatSync(join(this.#root,name)))!==s)throw Error();
     return {records:names.length,plans:groups.size,intents,unresolved,reviewRequired,expectedObserved};
   }catch{throw Error("JOURNAL_RECOVERY_AUDIT_FAILED");}
 }

}
