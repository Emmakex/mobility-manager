import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomBytes} from "node:crypto";
import {request} from "node:http";
import {WebAccessPolicy,WEB_ORIGIN,WEB_ISSUER,WEB_CLIENT} from "../src/auth/web-access.ts";
import {WebSessions} from "../src/auth/web-sessions.ts";
import {startPrivateWebLab} from "../src/runtime/private-web-lab.ts";
import {startSocketProxyLab} from "../src/runtime/connection-proxy.ts";
import {ClientReviewController} from "../src/crm/client-review-controller.ts";
import {ClientOperationJournal} from "../src/crm/client-operation-journal.ts";
import {HEADERS} from "../src/crm/schema.ts";
test("owner browser reviews then confirms one synthetic client write through Unix proxy",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"mobility-client-review-")),webPath=join(dir,"web.sock"),proxyPath=join(dir,"proxy.sock");
 const journal=new ClientOperationJournal(dir,randomBytes(32));
 const owner="11111111-1111-4111-8111-111111111111",staff="22222222-2222-4222-8222-222222222222",now=Date.now(),asOf=new Date(now).toISOString();
 let subject=owner,sends=0,locked=false;
 const grid={source:"google-sheets",asOf,rowCount:301,rows:[[...HEADERS.Clientes]]};
 const controller=new ClientReviewController({journal,now:()=>now,readGrid:async()=>structuredClone(grid),withExclusiveWriter:async fn=>{assert.equal(locked,false);locked=true;try{return await fn();}finally{locked=false;}},sendOnce:async body=>{
  assert.equal(locked,true);sends++;const row=Array(11).fill("");for(const entry of body.data){const m=entry.range.match(/!([A-Z])2$/)!;row[m[1].charCodeAt(0)-65]=entry.values[0][0];}grid.rows.push(row);
 }});
 const policy=new WebAccessPolicy({workspaceId:"mobility-owner",ownerSubject:owner,members:[{subject:owner,role:"owner",enabled:true},{subject:staff,role:"commercial",enabled:true}]});
 const sessions=new WebSessions(policy,{exchange:async()=>subject,introspect:async token=>({active:true,iss:WEB_ISSUER,sub:token,client_id:WEB_CLIENT,aud:WEB_CLIENT,scope:"openid",exp:Math.floor(now/1000)+120})},()=>now);
 const unused=()=>{throw Error("UNEXPECTED_CRM_READ");},empty=()=>({source:"google-sheets",asOf,total:0,nextOffset:null,rows:[]});
 const web=await startPrivateWebLab({policy,sessions,reader:{dashboard:unused,listClients:empty,listOpportunities:unused,listInventory:unused},socket:{path:webPath},now:()=>now,clientReview:controller});
 try{
 const proxy=await startSocketProxyLab({callback:"https://chatgpt.com/connector_platform_oauth_redirect",web:true,clientReview:true,loadCa:async()=>{throw Error("UNEXPECTED_ISSUER");}},proxyPath,webPath);
 try{
 const call=(path:string,cookie?:string,body?:string,origin=WEB_ORIGIN)=>new Promise<{status:number;headers:import("node:http").IncomingHttpHeaders;body:string}>((ok,fail)=>{
 const req=request({socketPath:proxyPath,path,method:body===undefined?"GET":"POST",headers:{host:new URL(WEB_ORIGIN).host,...(cookie?{cookie}:{}),...(body===undefined?{}:{origin,"content-type":"application/x-www-form-urlencoded","content-length":Buffer.byteLength(body)})},agent:false,signal:AbortSignal.timeout(3000)},res=>{
 const chunks:Buffer[]=[];res.on("data",v=>chunks.push(Buffer.from(v)));res.on("error",fail);res.on("end",()=>ok({status:res.statusCode!,headers:res.headers,body:Buffer.concat(chunks).toString()}));
 });req.on("error",fail);req.end(body);
 });
 async function login(){const l=await call("/app/login");const state=new URL(l.headers.location!).searchParams.get("state")!;const c=l.headers["set-cookie"]![0].split(";")[0];const done=await call("/app/callback?"+new URLSearchParams({state,code:"fixture",iss:WEB_ISSUER}),c);assert.equal(done.status,303);return done.headers["set-cookie"]!.find(s=>s.startsWith("__Host-mobility-session="))!.split(";")[0];}
 const token=await login(),page=await call("/app/clients",token);assert.equal(page.status,200);assert.match(page.body,/Revisar alta/);
 const csrf=page.body.match(/name="csrf" value="([A-Za-z0-9_-]{43})"/)![1];
 const preview=new URLSearchParams({action:"create",csrf,name:"Cliente <fixture>",line:"Transportes"}).toString();
 assert.equal((await call("/app/clients",token,preview,"https://invalid.example")).status,403);
 assert.equal((await call("/app/clients",undefined,preview)).status,403);
 subject=staff;const staffCookie=await login();assert.doesNotMatch((await call("/app/clients",staffCookie)).body,/Revisar alta/);assert.equal((await call("/app/clients",staffCookie,preview)).status,403);
 subject=owner;const other=await login();assert.equal((await call("/app/clients",other,preview)).status,503);
 const review=await call("/app/clients",token,preview);assert.equal(review.status,200);assert.equal(sends,0);assert.match(review.body,/Cliente &lt;fixture&gt;/);assert.equal(review.headers["referrer-policy"],"same-origin");
 const confirm=review.body.match(/name="csrf" value="([A-Za-z0-9_-]{43})"/)![1];const body=new URLSearchParams({action:"confirm",csrf:confirm}).toString();
 const result=await call("/app/clients",token,body);assert.equal(result.status,200);assert.match(result.body,/Resultado esperado verificado/);assert.equal(sends,1);
 assert.equal((await call("/app/clients",token,body)).status,503);assert.equal(sends,1);
 }finally{await proxy.close();}
 }finally{await web.close();await rm(dir,{recursive:true,force:true});}
});
