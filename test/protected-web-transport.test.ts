import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {request} from "node:http";
import {WebAccessPolicy,WEB_ORIGIN,WEB_ISSUER,WEB_CLIENT} from "../src/auth/web-access.ts";
import {WebSessions} from "../src/auth/web-sessions.ts";
import {startPrivateWebLab} from "../src/runtime/private-web-lab.ts";
import {startSocketProxyLab} from "../src/runtime/connection-proxy.ts";
const subject="11111111-1111-4111-8111-111111111111";
test("Unix web transport authenticates through proxy, denies anonymous directory and never falls back to TCP",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"mobility-web-socket-"));
 const webPath=join(dir,"web.sock"),proxyPath=join(dir,"proxy.sock");
 const policy=new WebAccessPolicy({workspaceId:"mobility-owner",ownerSubject:subject,members:[{subject,role:"owner",enabled:true}]});
 const now=Date.now();
 const sessions=new WebSessions(policy,{exchange:async()=>"fixture",introspect:async()=>({active:true,iss:WEB_ISSUER,sub:subject,client_id:WEB_CLIENT,aud:WEB_CLIENT,scope:"openid",exp:Math.floor(now/1000)+120})},()=>now);
 const unused=()=>{throw Error("UNEXPECTED_CRM_READ");};
 const web=await startPrivateWebLab({policy,sessions,reader:{dashboard:unused,listClients:unused,listOpportunities:unused,listInventory:unused},socket:{path:webPath},now:()=>now});
 let closed=false;
 try{
 const proxy=await startSocketProxyLab({callback:"https://chatgpt.com/connector_platform_oauth_redirect",web:true,loadCa:async()=>{throw Error("UNEXPECTED_ISSUER");}},proxyPath,webPath);
 try{
 const call=(path:string,cookie?:string,method="GET")=>new Promise<{status:number;headers:import("node:http").IncomingHttpHeaders;body:string}>((ok,fail)=>{
 const req=request({socketPath:proxyPath,path,method,headers:{host:new URL(WEB_ORIGIN).host,...(cookie?{cookie}:{})},agent:false,signal:AbortSignal.timeout(3000)},res=>{
 const chunks:Buffer[]=[];res.on("data",v=>chunks.push(Buffer.from(v)));res.on("error",fail);res.on("end",()=>ok({status:res.statusCode!,headers:res.headers,body:Buffer.concat(chunks).toString()}));
 });req.on("error",fail);req.end();
 });
 assert.equal((await call("/app/users")).status,401);
 const login=await call("/app/login");assert.equal(login.status,303);
 const state=new URL(login.headers.location!).searchParams.get("state")!;
 const cookie=login.headers["set-cookie"]![0].split(";")[0];
 const q=new URLSearchParams({state,code:"fixture",iss:WEB_ISSUER});
 const done=await call("/app/callback?"+q,cookie);assert.equal(done.status,303);
 const session=done.headers["set-cookie"]!.find(s=>s.startsWith("__Host-mobility-session="))!.split(";")[0];
 const users=await call("/app/users",session);assert.equal(users.status,200);assert.match(users.body,/Directorio de usuarios/);
 assert.equal((await call("/app/users",session,"POST")).status,404);
 await web.close();closed=true;
 assert.equal((await call("/app/users",session)).status,502);
 }finally{await proxy.close();}
 }finally{if(!closed)await web.close();await rm(dir,{recursive:true,force:true});}
});
