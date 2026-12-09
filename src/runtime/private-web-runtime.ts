// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Fixed private runtime; requires separately provisioned web identity and explicit deployment.
import {open,lstat,constants} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {z} from "zod";
import {readPrivateFile} from "../auth/private-file.ts";
import {WebAccessPolicy} from "../auth/web-access.ts";
import {WebSessions} from "../auth/web-sessions.ts";
import {createPrivateWebProvider} from "../auth/private-web-provider.ts";
import {createSocketReader} from "../crm/dashboard-ipc.ts";
import {startPrivateWebLab} from "./private-web-lab.ts";
const BASE="/etc/mobility-web",TRUST="/etc/mobility-connection/issuer-trust.pem";
const config=z.object({clientSecret:z.string().regex(/^[a-f0-9]{64}$/),membership:z.unknown()}).strict();
export function parseWebRuntimeConfig(raw:string){
 const v=config.parse(JSON.parse(raw));
 return {clientSecret:v.clientSecret,policy:new WebAccessPolicy(v.membership)};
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
 if(process.argv.length!==2||typeof process.getuid!=="function"||process.getuid()===0)throw Error("INVALID_WEB_RUNTIME");
 if(process.env.LISTEN_PID!==String(process.pid)||process.env.LISTEN_FDS!=="1")throw Error("PRIVATE_WEB_SOCKET_REQUIRED");
 await rootDirectory("/etc");await rootDirectory(BASE);
 const {clientSecret,policy}=parseWebRuntimeConfig(await readPrivateFile(BASE+"/web.json",32768));
 await loadCa();
 const sessions=new WebSessions(policy,createPrivateWebProvider({clientSecret,loadCa}));
 const app=await startPrivateWebLab({policy,sessions,reader:createSocketReader(),socket:{fd:3}});
 let closing=false;
 const close=()=>{if(closing)return;closing=true;void app.close().catch(()=>{process.exitCode=1;});};
 process.once("SIGTERM",close);process.once("SIGINT",close);
 console.log("MOBILITY_PRIVATE_WEB_LISTENER_READY");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 main().catch(()=>{console.error("MOBILITY_PRIVATE_WEB_STARTUP_FAILED");process.exitCode=1;});
}
