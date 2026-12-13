// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Candidate fixed systemd socket runtime. No default/public listener.
import {fstatSync} from "node:fs";
import {open,lstat,access,constants} from "node:fs/promises";
import {join} from "node:path";
import {validCredentialMetadata} from "../auth/writer-system-credential.ts";
import {staffRuntimeConfig,createStaffTokenSupplier} from "../auth/staff-token-provider.ts";
import {staffIdentityAdapter} from "../auth/staff-identity-adapter.ts";
import {staffEnrollmentStore,assertStaffAuditQuiescent} from "../auth/staff-enrollment-store.ts";
import {StaffEnrollmentController} from "../auth/staff-enrollment.ts";
import {createStaffEnrollmentWorker} from "../auth/staff-enrollment-ipc.ts";
import {createOwnerSessionResolver} from "../auth/owner-session-ipc.ts";
const DIR="/run/credentials/mobility-staff-enrollment.service",ROOT="/var/lib/mobility-staff";
async function credential(name:"client.json"|"tls.crt"){
 const uid=process.getuid?.();
 if(!uid||process.env.CREDENTIALS_DIRECTORY!==DIR)throw Error();
 const parent=await lstat(DIR);
 if(!parent.isDirectory()||parent.isSymbolicLink()||(parent.uid!==0&&parent.uid!==uid)||(parent.mode&0o027)!==0)throw Error();
 const fd=await open(join(DIR,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const s=await fd.stat();
  if(!s.isFile()||!validCredentialMetadata(s.uid,s.gid,s.mode,uid)||s.size<20||s.size>32768)throw Error();
  const b=Buffer.alloc(s.size+1);
  try{
   let n=0;while(n<b.length){const a=await fd.read(b,n,b.length-n,null);if(!a.bytesRead)break;n+=a.bytesRead;}
   if(n!==s.size)throw Error();
   return new TextDecoder("utf-8",{fatal:true}).decode(b.subarray(0,n));
  }finally{b.fill(0);}
 }finally{await fd.close();}
}
async function unreadable(path:string){
 try{await access(path,constants.R_OK);}catch(e){if(["EACCES","EPERM","ENOENT"].includes((e as NodeJS.ErrnoException).code??""))return;throw Error();}
 throw Error();
}
try{
 const uid=process.getuid?.(),gid=process.getgid?.();
 if(process.argv.length!==2||!uid||!gid||process.env.LISTEN_PID!==String(process.pid)||process.env.LISTEN_FDS!=="1"||process.env.LISTEN_FDNAMES!=="staff-enrollment"||!fstatSync(3).isSocket())throw Error();
 for(const path of ["/var","/var/lib",ROOT]){
  const s=await lstat(path);if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==0||(s.mode&0o022)!==0)throw Error();
 }
 for(const path of ["/etc/mobility-staff/client.json","/etc/mobility-writer/journal-aes256.key","/etc/mobility-writer/client.json","/etc/mobility-runtime/credentials/client.json","/etc/mobility-web/web.json"])await unreadable(path);
 const config=staffRuntimeConfig.parse(JSON.parse(await credential("client.json"))),ca=await credential("tls.crt");
 const opts={members:ROOT+"/members",audit:ROOT+"/audit",custody:{uid,gid},owner:config.ownerSubject};
 assertStaffAuditQuiescent(opts);
 const store=staffEnrollmentStore(opts);
 const token=createStaffTokenSupplier({clientSecret:config.clientSecret,serviceSubject:config.serviceSubject,ca});
 const identity=staffIdentityAdapter({ownerSubject:config.ownerSubject,groupId:config.groupId,token,loadCa:async()=>ca});
 const controller=new StaffEnrollmentController(config.ownerSubject,{...store,...identity});
 const resolveOwner=createOwnerSessionResolver({ownerSubject:config.ownerSubject});
 let closing=false;
 const server=createStaffEnrollmentWorker({controller,resolveOwner:async session=>{
  if(closing)return null;const p=await resolveOwner(session);return closing?null:p;
 }});
 server.once("error",()=>{console.error("MOBILITY_STAFF_ENROLLMENT_FAILED");process.exitCode=1;});
 server.listen({fd:3},()=>console.log("MOBILITY_STAFF_ENROLLMENT_READY"));
 process.once("SIGTERM",()=>{closing=true;server.close();server.closeIdleConnections();});
}catch{console.error("MOBILITY_STAFF_ENROLLMENT_STARTUP_BLOCKED");process.exitCode=1;}
