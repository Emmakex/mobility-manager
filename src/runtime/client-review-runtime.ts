// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Fixed supervised runtime. No ambient credentials or default write mode.
import {open,lstat,constants,access} from "node:fs/promises";
import {fstatSync} from "node:fs";
import {join} from "node:path";
import {validCredentialMetadata} from "../auth/writer-system-credential.ts";
import {privateWriterIssuerSubject} from "../auth/private-writer-issuer.ts";
import {isolatedWriterToken} from "../auth/google-writer-federation.ts";
import {ClientOperationJournal} from "../crm/client-operation-journal.ts";
import {createClientGridReader} from "../crm/client-grid-ipc.ts";
import {createRestrictedClientReviewWorker} from "../crm/restricted-client-review-worker.ts";
import {createWriterWindowGuard,parseWriterWindow} from "../crm/writer-window.ts";
const DIR="/run/credentials/mobility-client-review.service";
const JOURNAL="/var/lib/mobility-client-journal",STATE="/var/lib/mobility-writer-window";
async function credential(name:"window.json"|"client.json"|"public-identity.json"|"tls.crt"|"journal.key",exact?:number){
 const uid=process.getuid?.();
 if(!uid||process.env.CREDENTIALS_DIRECTORY!==DIR)throw Error();
 const parent=await lstat(DIR);
 if(!parent.isDirectory()||(parent.uid!==0&&parent.uid!==uid)||(parent.mode&0o027)!==0)throw Error();
 const fd=await open(join(DIR,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const s=await fd.stat();
  if(!s.isFile()||!validCredentialMetadata(s.uid,s.gid,s.mode,uid)||s.size<1||s.size>32768||(exact!==undefined&&s.size!==exact))throw Error();
  const b=Buffer.alloc(s.size+1);let n=0;
  while(n<b.length){const a=await fd.read(b,n,b.length-n,null);if(!a.bytesRead)break;n+=a.bytesRead;}
  if(n!==s.size)throw Error();
  return b.subarray(0,n);
 }finally{await fd.close();}
}
async function text(name:"window.json"|"client.json"|"public-identity.json"|"tls.crt"){
 const b=await credential(name);try{return new TextDecoder("utf-8",{fatal:true}).decode(b);}finally{b.fill(0);}
}
async function unreadable(path:string){
 try{await access(path,constants.R_OK);}catch(e){if(["EACCES","EPERM","ENOENT"].includes((e as NodeJS.ErrnoException).code??""))return;throw Error();}
 throw Error();
}
try{
 if(process.argv.length!==2||!process.getuid?.()||process.env.LISTEN_PID!==String(process.pid)||process.env.LISTEN_FDS!=="1"||!fstatSync(3).isSocket())throw Error();
 await unreadable("/etc/mobility-writer/journal-aes256.key");
 await unreadable("/etc/mobility-runtime/credentials/client.json");
 await unreadable("/etc/mobility-web/web.json");
 const w=parseWriterWindow(JSON.parse(await text("window.json"))),guard=createWriterWindowGuard(STATE,w);
 if(!guard.live(90000))throw Error();
 const key=await credential("journal.key",32);
 let journal:ClientOperationJournal;
 try{journal=new ClientOperationJournal(JOURNAL,key);}finally{key.fill(0);}
 if(journal.auditQuiescent().reviewRequired!==0)throw Error();
 const client=await text("client.json"),identity=await text("public-identity.json"),ca=await text("tls.crt");
 const subject=privateWriterIssuerSubject({loadClient:async()=>client,loadIdentity:async()=>identity,loadCa:async()=>ca});
 let closing=false;
 const server=createRestrictedClientReviewWorker({
  ownerSubject:w.ownerSubject,workbookId:w.workbookId,journal,
  readGrid:createClientGridReader({workbookId:w.workbookId}),
  withExclusiveWriter:fn=>guard.withExclusiveWriter(fn),
  verifyCustody:async()=>!closing&&await guard.verifyCustody(),
  createWriterToken:currentOwner=>{
   const issue=isolatedWriterToken({audience:"//iam.googleapis.com/projects/"+w.projectNumber+"/locations/global/workloadIdentityPools/mobility-writer/providers/private-oidc",serviceAccount:"mobility-crm-writer@kairoseth-mobility-manager.iam.gserviceaccount.com",subject});
   const valid=async()=>{const p=await currentOwner();return !closing&&guard.live(20000)&&p?.subject===w.ownerSubject&&p.role==="owner"&&p.workspaceId==="mobility-owner"&&p.expiresAt>Date.now()+20000;};
   return async()=>{if(!await valid())throw Error();const token=await issue();if(!await valid())throw Error();return token;};
  }
 });
 server.once("error",()=>{console.error("MOBILITY_CLIENT_REVIEW_FAILED");process.exitCode=1;});
 server.listen({fd:3},()=>console.log("MOBILITY_CLIENT_REVIEW_WINDOW_READY"));
 process.once("SIGTERM",()=>{closing=true;server.close();});
}catch{console.error("MOBILITY_CLIENT_REVIEW_FAILED");process.exitCode=1;}
