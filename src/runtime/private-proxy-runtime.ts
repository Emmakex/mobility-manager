// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Status-only upstream proxy. Reads only root-managed public configuration and CA.
import {open,lstat,constants} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {validCallback} from "./connection-routing.ts";
import {startPrivateConnectionProxy,startActivatedConnectionProxy,trustedCa} from "./connection-proxy.ts";
const BASE="/etc/mobility-connection";
export function parseProxyConfig(raw:string){
  const v:unknown=JSON.parse(raw);
  if(!v||typeof v!=="object"||Array.isArray(v))throw Error("INVALID_PROXY_CONFIG");
  const x=v as Record<string,unknown>;
  if(Object.keys(x).length!==2||!(x.profile==="status"||x.profile==="status-web")||typeof x.callback!=="string"||!validCallback(x.callback))throw Error("INVALID_PROXY_CONFIG");
  return Object.freeze({callback:x.callback,profile:x.profile as "status"|"status-web"});
}
async function rootDirectory(path:string){
  const s=await lstat(path);
  if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==0||(s.mode&0o022)!==0)throw Error("INVALID_PROXY_DIRECTORY");
}
async function publicFile(name:"proxy-callback.json"|"issuer-trust.pem",max:number){
  await rootDirectory("/etc");await rootDirectory(BASE);
  const fd=await open(BASE+"/"+name,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const s=await fd.stat();
    if(!s.isFile()||s.uid!==0||s.gid!==0||(s.mode&0o777)!==0o444||s.size<1||s.size>max)throw Error("INVALID_PROXY_PUBLIC_FILE");
    const buffer=Buffer.alloc(max+1);let n=0;
    while(n<buffer.length){const r=await fd.read(buffer,n,buffer.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}
    if(n<1||n>max)throw Error("INVALID_PROXY_PUBLIC_FILE");
    return new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,n));
  }finally{await fd.close();}
}
async function main(){
  const staff=process.argv.length===3&&process.argv[2]==="--staff-client-review";
  const reviews=staff||(process.argv.length===3&&process.argv[2]==="--client-review");
  if((process.argv.length!==2&&!reviews)||typeof process.getuid!=="function"||process.getuid()===0)throw Error("INVALID_PROXY_RUNTIME");
  const cfg=parseProxyConfig(await publicFile("proxy-callback.json",4096));
  const loadCa=()=>publicFile("issuer-trust.pem",32768);
  trustedCa(await loadCa());
  const activated=process.env.LISTEN_PID===String(process.pid)&&process.env.LISTEN_FDS==="1";
  if(reviews&&cfg.profile!=="status-web")throw Error("INVALID_PROXY_RUNTIME");
  if(cfg.profile==="status-web"&&!activated)throw Error("PRIVATE_PROXY_SOCKET_REQUIRED");
  if(cfg.profile==="status"&&(process.env.LISTEN_PID!==undefined||process.env.LISTEN_FDS!==undefined))throw Error("UNEXPECTED_ACTIVATION");
  const proxy=cfg.profile==="status-web"?await startActivatedConnectionProxy({callback:cfg.callback,loadCa,web:true,clientReview:reviews,staffEnrollment:staff}):await startPrivateConnectionProxy({callback:cfg.callback,loadCa});
  let closing=false;
  const close=()=>{if(closing)return;closing=true;void proxy.close().catch(()=>{process.exitCode=1;});};
  process.once("SIGTERM",close);process.once("SIGINT",close);
  console.log("MOBILITY_PRIVATE_PROXY_LISTENER_READY");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  main().catch(()=>{console.error("MOBILITY_PRIVATE_PROXY_STARTUP_FAILED");process.exitCode=1;});
}
