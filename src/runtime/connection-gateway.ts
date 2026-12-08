// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Status-only runtime candidate. No production installer or public route.
import {open,constants,lstat} from "node:fs/promises";
import {z} from "zod";
import {readPrivateFile} from "../auth/private-file.ts";
import {MobilityResourcePolicy} from "../auth/mcp-resource.ts";
import {createPrivateConnectionIntrospector} from "../auth/private-connection-introspection.ts";
import {startMobilityConnectionGateway,startMobilityDashboardGateway} from "../mcp/oauth-http-lab.ts";
import {readDashboardSocket} from "../crm/dashboard-ipc.ts";
const BASE="/etc/mobility-connection";
const CONFIG=BASE+"/resource.json",TRUST=BASE+"/issuer-trust.pem";
const resource="https://mobility.kairoseth.com/mcp";
const issuer="https://mobility.kairoseth.com/realms/mobility-connection";
const schema=z.object({
  resource:z.literal(resource),issuer:z.literal(issuer),clientId:z.literal(resource),
  clientSecret:z.string().regex(/^[a-f0-9]{64}$/),ownerSubject:z.string().uuid(),
  workspaceId:z.literal("mobility-owner"),profile:z.enum(["status","dashboard"])
}).strict();
export function parseConnectionConfig(raw:string){return schema.parse(JSON.parse(raw));}
async function rootDirectory(path:string){
  const s=await lstat(path);
  if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==0||(s.mode&0o022)!==0)throw Error("INVALID_CONNECTION_DIRECTORY");
}
async function loadTrust(){
  await rootDirectory("/etc");
  await rootDirectory(BASE);
  const fd=await open(TRUST,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const stat=await fd.stat();
    if(!stat.isFile()||stat.uid!==0||(stat.mode&0o022)!==0||stat.size<100||stat.size>32768)throw Error("INVALID_CONNECTION_TRUST");
    const buffer=Buffer.alloc(32769);let n=0;
    while(n<buffer.length){const r=await fd.read(buffer,n,buffer.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}
    if(n<100||n>32768)throw Error("INVALID_CONNECTION_TRUST");
    return new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,n));
  }finally{await fd.close();}
}
async function main(){
  if(process.argv.length!==2||typeof process.getuid!=="function"||process.getuid()===0)throw Error("INVALID_CONNECTION_RUNTIME");
  await rootDirectory("/etc");await rootDirectory(BASE);
  const cfg=parseConnectionConfig(await readPrivateFile(CONFIG,8192));
  await loadTrust(); // Validate file custody at startup; certificate and TLS are validated at every introspection.
  const introspect=createPrivateConnectionIntrospector({clientId:cfg.clientId,clientSecret:cfg.clientSecret,loadCa:loadTrust});
  const policy=new MobilityResourcePolicy({resource:cfg.resource,issuer:cfg.issuer,clientId:"mobility-chatgpt",ownerSubject:cfg.ownerSubject,workspaceId:cfg.workspaceId},{introspect,profile:cfg.profile});
  const gateway=cfg.profile==="dashboard"?await startMobilityDashboardGateway(policy,()=>readDashboardSocket()):await startMobilityConnectionGateway(policy);
  let closing=false;
  const close=()=>{if(closing)return;closing=true;void gateway.close().catch(()=>{process.exitCode=1;});};
  process.once("SIGTERM",close);process.once("SIGINT",close);
  console.log(cfg.profile==="dashboard"?"MOBILITY_CONNECTION_DASHBOARD_LISTENER_READY":"MOBILITY_CONNECTION_STATUS_LISTENER_READY");
}
if(process.argv[1]&&import.meta.url===new URL("file://"+process.argv[1]).href){
  main().catch(()=>{console.error("MOBILITY_CONNECTION_STARTUP_FAILED");process.exitCode=1;});
}
