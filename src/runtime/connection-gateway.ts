// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Status-only runtime candidate. No production installer or public route.
import {open,constants,lstat} from "node:fs/promises";
import {z} from "zod";
import {readPrivateFile} from "../auth/private-file.ts";
import {MobilityResourcePolicy} from "../auth/mcp-resource.ts";
import {createPrivateConnectionIntrospector} from "../auth/private-connection-introspection.ts";
import {startMobilityConnectionGateway,startMobilityDashboardGateway,startMobilityRecordsGateway} from "../mcp/oauth-http-lab.ts";
import {readDashboardSocket,createSocketReader} from "../crm/dashboard-ipc.ts";
const BASE="/etc/mobility-connection";
const CONFIG=BASE+"/resource.json",TRUST=BASE+"/issuer-trust.pem";
const resource="https://mobility.kairoseth.com/mcp";
const issuer="https://mobility.kairoseth.com/realms/mobility-connection";
const schema=z.object({
  resource:z.literal(resource),issuer:z.literal(issuer),clientId:z.literal(resource),
  clientSecret:z.string().regex(/^[a-f0-9]{64}$/),ownerSubject:z.string().uuid(),
  workspaceId:z.literal("mobility-owner"),profile:z.literal("status")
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
// The root-owned deployment switch is separate from the backed-up identity.
async function enabled(path:string,expected:string){
  const size=Buffer.byteLength(expected);
  let stat;
  try{stat=await lstat(path);}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return false;throw e;}
  if(!stat.isFile()||stat.isSymbolicLink()||stat.uid!==0||stat.gid!==0||(stat.mode&0o777)!==0o444||stat.size!==size)throw Error("INVALID_DASHBOARD_SWITCH");
  const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const s=await fd.stat();
    if(s.dev!==stat.dev||s.ino!==stat.ino||s.uid!==0||s.gid!==0||(s.mode&0o777)!==0o444||s.size!==size)throw Error("INVALID_DASHBOARD_SWITCH");
    const buffer=Buffer.alloc(size+1);const read=await fd.read(buffer,0,buffer.length,0);
    if(read.bytesRead!==size||buffer.subarray(0,size).toString("utf8")!==expected)throw Error("INVALID_DASHBOARD_SWITCH");
    return true;
  }finally{await fd.close();}
}
export function dashboardEnabled(path=BASE+"/dashboard.enabled"){return enabled(path,"dashboard-read\n");}
export function recordsEnabled(path=BASE+"/records.enabled"){return enabled(path,"records-read\n");}
async function main(){
  if(process.argv.length!==2||typeof process.getuid!=="function"||process.getuid()===0)throw Error("INVALID_CONNECTION_RUNTIME");
  await rootDirectory("/etc");await rootDirectory(BASE);
  const cfg=parseConnectionConfig(await readPrivateFile(CONFIG,8192));
  await loadTrust(); // Validate file custody at startup; certificate and TLS are validated at every introspection.
  const introspect=createPrivateConnectionIntrospector({clientId:cfg.clientId,clientSecret:cfg.clientSecret,loadCa:loadTrust});
  const dashboard=await dashboardEnabled(),records=await recordsEnabled();
  if(records&&!dashboard)throw Error("INVALID_RECORDS_SWITCH");
  const profile=records?"records":dashboard?"dashboard":"status";
  const policy=new MobilityResourcePolicy({resource:cfg.resource,issuer:cfg.issuer,clientId:"mobility-chatgpt",ownerSubject:cfg.ownerSubject,workspaceId:cfg.workspaceId},{introspect,profile});
  const gateway=profile==="records"?await startMobilityRecordsGateway(policy,createSocketReader()):profile==="dashboard"?await startMobilityDashboardGateway(policy,()=>readDashboardSocket()):await startMobilityConnectionGateway(policy);
  let closing=false;
  const close=()=>{if(closing)return;closing=true;void gateway.close().catch(()=>{process.exitCode=1;});};
  process.once("SIGTERM",close);process.once("SIGINT",close);
  console.log(profile==="records"?"MOBILITY_CONNECTION_RECORDS_LISTENER_READY":profile==="dashboard"?"MOBILITY_CONNECTION_DASHBOARD_LISTENER_READY":"MOBILITY_CONNECTION_STATUS_LISTENER_READY");
}
if(process.argv[1]&&import.meta.url===new URL("file://"+process.argv[1]).href){
  main().catch(()=>{console.error("MOBILITY_CONNECTION_STARTUP_FAILED");process.exitCode=1;});
}
