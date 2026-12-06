// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Persistent synthetic observations only. No real approval, execution or retry capability.
import {constants,openSync,closeSync,readSync,writeFileSync,fsyncSync,fstatSync,lstatSync,linkSync,unlinkSync,realpathSync} from "node:fs";
import {join,isAbsolute} from "node:path";
import {createHash,randomUUID} from "node:crypto";
import {inspectReconciliationLab,appendReconciliationObservation} from "./reconciliation-lab.ts";
type Context=Parameters<typeof inspectReconciliationLab>[0];
type Entries=Parameters<typeof inspectReconciliationLab>[1];
type Observation=Parameters<typeof appendReconciliationObservation>[2];
const MAX_BYTES=8192;
function hash(v:unknown){return createHash("sha256").update(JSON.stringify(v),"utf8").digest("hex");}
function root(path:string){
 if(!isAbsolute(path)||realpathSync(path)!==path)throw new Error("canonical private directory required");
 const st=lstatSync(path);
 if(!st.isDirectory()||st.uid!==process.getuid?.()||(st.mode&0o777)!==0o700)throw new Error("private owner-only directory required");
 return path;
}
function identity(c:Context){
 inspectReconciliationLab(c,[]);
 return {workspaceId:c.workspaceId,requestId:c.requestId,reviewFingerprint:c.reviewFingerprint,beforeDigest:c.beforeDigest,afterDigest:c.afterDigest};
}
function key(c:Context){return hash({version:1,workspaceId:c.workspaceId,requestId:c.requestId});}
function syncDir(path:string){
 const fd=openSync(path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
 try{fsyncSync(fd);}finally{closeSync(fd);}
}
function readRecord(path:string){
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
   const st=fstatSync(fd);
   if(!st.isFile()||st.uid!==process.getuid?.()||(st.mode&0o777)!==0o600||st.size<1||st.size>MAX_BYTES)throw new Error("invalid journal record");
   const bytes=Buffer.alloc(MAX_BYTES+1);
   let count=0;
   while(count<bytes.length){
     const n=readSync(fd,bytes,count,bytes.length-count,null);
     if(n===0)break;
     count+=n;
   }
   if(count!==st.size||count>MAX_BYTES)throw new Error("invalid record size");
   return bytes.subarray(0,count).toString("utf8");
 }finally{closeSync(fd);}
}
function envelope(c:Context,entries:Entries){
 const payload={version:1,context:identity(c),entries:entries.map(e=>({sequence:e.sequence,previousHash:e.previousHash,event:{kind:e.event.kind,on:e.event.on,observedDigest:e.event.observedDigest},hash:e.hash}))};
 return JSON.stringify({payload,checksum:hash(payload)});
}
function file(path:string,c:Context,sequence:number){return join(path,key(c)+"-"+sequence+".json");}
function exists(path:string){
 try{lstatSync(path);return true;}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return false;throw e;}
}
function recover(path:string,c:Context){
 const dir=root(path),ctx=identity(c);
 let entries:Entries=[];
 // Every committed sequence is immutable. A gap followed by a record fails closed.
 for(let seq=1;seq<=3;seq++){
   const name=file(dir,ctx,seq);
   if(!exists(name)){
     for(let next=seq+1;next<=4;next++)if(exists(file(dir,ctx,next)))throw new Error("journal sequence gap");
     break;
   }
   const raw=readRecord(name),p=JSON.parse(raw);
   if(!Array.isArray(p?.payload?.entries)||p.payload.entries.length!==seq)throw new Error("invalid journal sequence");
   const e=p.payload.entries[seq-1];
   const state=inspectReconciliationLab(ctx,entries);
   const next=appendReconciliationObservation(ctx,entries,e.event,state.head);
   if(raw!==envelope(ctx,next))throw new Error("journal integrity mismatch");
   entries=next;
 }
 if(exists(file(dir,ctx,4)))throw new Error("unexpected journal sequence");
 return {dir,context:ctx,entries,state:inspectReconciliationLab(ctx,entries)};
}
export function recoverReconciliationLab(path:string,c:Context){
 const r=recover(path,c);
 return {...r.state,entries:r.entries};
}
export function persistReconciliationObservation(path:string,c:Context,event:Observation,expectedHead:string){
 const r=recover(path,c),next=appendReconciliationObservation(r.context,r.entries,event,expectedHead);
 const target=file(r.dir,r.context,next.length),raw=envelope(r.context,next);
 if(Buffer.byteLength(raw,"utf8")>MAX_BYTES)throw new RangeError("record too large");
 const temp=join(r.dir,".audit-pending-"+randomUUID());
 const fd=openSync(temp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{
   try{writeFileSync(fd,raw,{encoding:"utf8"});fsyncSync(fd);}finally{closeSync(fd);}
   // Competing appenders target the same sequence. Never overwrite or retry automatically.
   linkSync(temp,target);
   syncDir(r.dir);
 }finally{unlinkSync(temp);syncDir(r.dir);}
 return recoverReconciliationLab(r.dir,r.context);
}
