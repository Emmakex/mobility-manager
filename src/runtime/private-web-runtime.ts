// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Fixed private runtime; requires separately provisioned web identity and explicit deployment.
import {fstatSync} from "node:fs";
import {open,lstat,constants} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {z} from "zod";
import {readPrivateFile} from "../auth/private-file.ts";
import {WebAccessPolicy} from "../auth/web-access.ts";
import {WebSessions} from "../auth/web-sessions.ts";
import {createPrivateWebProvider} from "../auth/private-web-provider.ts";
import {createSocketReader} from "../crm/dashboard-ipc.ts";
import {createOwnerSessionAuthority} from "../auth/owner-session-ipc.ts";
import {createClientReviewSocketAdapter} from "../crm/client-review-socket-adapter.ts";
import {createStaffEnrollmentSocketAdapter} from "../auth/staff-enrollment-socket-adapter.ts";
import {readStaffMemberships} from "../auth/staff-enrollment-store.ts";
import {startPrivateWebLab} from "./private-web-lab.ts";
const BASE="/etc/mobility-web",TRUST="/etc/mobility-connection/issuer-trust.pem";
const config=z.object({clientSecret:z.string().regex(/^[a-f0-9]{64}$/),membership:z.unknown()}).strict();
export function parseWebRuntimeConfig(raw:string,staffReader?:(owner:string)=>unknown){
 const v=config.parse(JSON.parse(raw));
 const owner=z.object({ownerSubject:z.string().uuid()}).passthrough().parse(v.membership).ownerSubject;
 return {clientSecret:v.clientSecret,policy:new WebAccessPolicy(v.membership,staffReader?()=>staffReader(owner):undefined)};
}
async function rootDirectory(path:string){
 const s=await lstat(path);
 if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==0||(s.mode&0o022)!==0)throw Error("INVALID_WEB_DIRECTORY");
}
async function loadCa(){
 await rootDirectory("/etc");await rootDirectory("/etc/mobility-connection");
 const fd=await open(TRUST,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const s=await fd.stat();
  if(!s.isFile()||s.uid!==0||s.gid!==0||(s.mode&0o777)!==0o444||s.size<100||s.size>32768)throw Error("INVALID_WEB_TRUST");
  const b=Buffer.alloc(32769);let n=0;
  while(n<b.length){const a=await fd.read(b,n,b.length-n,null);if(!a.bytesRead)break;n+=a.bytesRead;}
  if(n!==s.size||n>32768)throw Error("INVALID_WEB_TRUST");
  return new TextDecoder("utf-8",{fatal:true}).decode(b.subarray(0,n));
 }finally{await fd.close();}
}
async function main(){
 const staff=process.argv.length===3&&process.argv[2]==="--staff-review-sockets";
 const reviews=staff||(process.argv.length===3&&process.argv[2]==="--review-sockets");
 if((process.argv.length!==2&&!reviews)||typeof process.getuid!=="function"||process.getuid()===0)throw Error("INVALID_WEB_RUNTIME");
 if(process.env.LISTEN_PID!==String(process.pid)||process.env.LISTEN_FDS!==(reviews?"2":"1"))throw Error("PRIVATE_WEB_SOCKET_REQUIRED");
 let webFd:3|4=3,ownerFd:3|4=4;
 if(reviews){
  const names=(process.env.LISTEN_FDNAMES??"").split(":");
  if(names.length!==2||!names.includes("mobility-private-web.socket")||!names.includes("owner-session"))throw Error("PRIVATE_WEB_SOCKET_NAMES");
  webFd=names[0]==="mobility-private-web.socket"?3:4;ownerFd=webFd===3?4:3;
  if(!fstatSync(webFd).isSocket()||!fstatSync(ownerFd).isSocket())throw Error("PRIVATE_WEB_SOCKET_REQUIRED");
 }
 await rootDirectory("/etc");await rootDirectory(BASE);
 const members="/var/lib/mobility-staff/members";
 let staffReader:((owner:string)=>unknown)|undefined;
 if(staff){
  for(const path of ["/var","/var/lib","/var/lib/mobility-staff"])await rootDirectory(path);
  const s=await lstat(members);
  if(!s.isDirectory()||s.isSymbolicLink()||s.uid===0||s.uid===process.getuid()||s.gid===0||!process.getgroups?.().includes(s.gid)||(s.mode&0o777)!==0o750)throw Error("STAFF_MEMBERSHIP_CUSTODY");
  const custody={uid:s.uid,gid:s.gid};
  staffReader=owner=>readStaffMemberships(members,custody,owner);
 }
 const {clientSecret,policy}=parseWebRuntimeConfig(await readPrivateFile(BASE+"/web.json",32768),staffReader);
 await loadCa();
 const sessions=new WebSessions(policy,createPrivateWebProvider({clientSecret,loadCa}));
 const authority=reviews?createOwnerSessionAuthority({sessions,policy}):undefined;
 if(authority){
  await new Promise<void>((ok,fail)=>{authority.once("error",fail);authority.listen({fd:ownerFd},()=>{authority.off("error",fail);ok();});});
  authority.on("error",()=>{console.error("MOBILITY_OWNER_SESSION_FAILED");authority.close();process.exitCode=1;});
 }
 const app=await startPrivateWebLab({policy,sessions,reader:createSocketReader(),socket:{fd:webFd},clientReview:reviews?createClientReviewSocketAdapter():undefined,staffEnrollment:staff?createStaffEnrollmentSocketAdapter():undefined}).catch(e=>{authority?.close();throw e;});
 let closing=false;
 const close=()=>{if(closing)return;closing=true;authority?.close();void app.close().catch(()=>{process.exitCode=1;});};
 process.once("SIGTERM",close);process.once("SIGINT",close);
 console.log("MOBILITY_PRIVATE_WEB_LISTENER_READY");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 main().catch(()=>{console.error("MOBILITY_PRIVATE_WEB_STARTUP_FAILED");process.exitCode=1;});
}
