import test from "node:test";
import assert from "node:assert/strict";
import {request} from "node:http";
import {selectRoute,authorizationPath,validOAuthForm,authorizationMetadata} from "../src/runtime/connection-routing.ts";
import {startConnectionProxy} from "../src/runtime/connection-proxy.ts";
import {parseProxyConfig} from "../src/runtime/private-proxy-runtime.ts";
import {parseWebRuntimeConfig} from "../src/runtime/private-web-runtime.ts";
import {WEB_CLIENT,WEB_CALLBACK,WEB_ORIGIN,WEB_ISSUER,WebAccessPolicy} from "../src/auth/web-access.ts";
import {WebSessions} from "../src/auth/web-sessions.ts";
import {startPrivateWebLab} from "../src/runtime/private-web-lab.ts";
const cb="https://chatgpt.com/connector_platform_oauth_redirect";
const q={client_id:WEB_CLIENT,redirect_uri:WEB_CALLBACK,response_type:"code",scope:"openid",state:"a".repeat(43),code_challenge:"b".repeat(43),code_challenge_method:"S256"};
const auth=(v:Record<string,string>={})=>authorizationPath+"?"+new URLSearchParams({...q,...v});
test("web remains off by default; exact opt-in routes and distinct web authorization",()=>{
 assert.equal(selectRoute("GET","/app",cb),null);
 assert.equal(selectRoute("GET",auth(),cb),null);
 assert.equal(selectRoute("GET",auth(),cb,true)?.target,"issuer");
 for(const p of ["/app","/app/login","/app/dashboard","/app/clients","/app/opportunities","/app/inventory","/app/finance","/app/users","/app/callback?code=fixture&state=fixture&iss=fixture"])assert.equal(selectRoute("GET",p,cb,true)?.target,"web",p);
 assert.equal(selectRoute("POST","/app/logout",cb,true)?.target,"web");
 for(const p of ["/app/","/app/admin","/app/users?x=1","/app/%63lients","/app/../admin","/app/callback","/app/login?next=evil","/admin","/realms/master/.well-known/openid-configuration","/realms/mobility-connection/protocol/openid-connect/token/introspect"])assert.equal(selectRoute("GET",p,cb,true),null,p);
 const invalidAuthorization:Record<string,string>[]=[{scope:"openid mobility:read"},{redirect_uri:cb},{code_challenge_method:"plain"},{client_id:"admin-cli"},{state:"short"},{resource:"https://mobility.kairoseth.com/mcp"}];
 for(const v of invalidAuthorization)assert.equal(selectRoute("GET",auth(v),cb,true),null);
 assert.equal(selectRoute("GET",auth()+"&state="+"c".repeat(43),cb,true),null);
 assert.equal(selectRoute("POST","/realms/mobility-connection/login-actions/authenticate?client_id=mobility-web&tab_id=fixture",cb,true)?.kind,"login");
 assert.equal(selectRoute("POST","/realms/mobility-connection/login-actions/authenticate?client_id=mobility-web&tab_id=fixture",cb),null);
 assert.deepEqual(authorizationMetadata().scopes_supported,["mobility:read"]);
 const basic="Basic "+Buffer.from(WEB_CLIENT+":"+"a".repeat(64)).toString("base64");
 assert.equal(validOAuthForm("token",new URLSearchParams({grant_type:"authorization_code",code:"fixture",code_verifier:"b".repeat(43),redirect_uri:WEB_CALLBACK}).toString(),cb,basic),false);
});
test("web proxy passes only app cookies to local web and rejects bearer and unexpected routes",async()=>{
 let forwarded=0;
 const app=await startConnectionProxy({callback:cb,web:true,loadCa:async()=>{throw Error("web must not need issuer trust at proxy");}},async(input,res)=>{
  forwarded++;assert.equal(input.route.target,"web");assert.equal(input.headers.cookie,"__Host-mobility-session=fixture");assert.equal(input.headers.authorization,undefined);assert.equal(input.ca,undefined);
  res.writeHead(200,{"content-type":"text/plain"});res.end("fixture");
 });
 const call=(path:string,headers:Record<string,string>={},method="GET")=>new Promise<number>((ok,fail)=>{
   const req=request("http://127.0.0.1:"+app.port+path,{method,headers:{host:new URL(WEB_ORIGIN).host,cookie:"KEYCLOAK_SESSION=private; __Host-mobility-session=fixture; other=other",...headers}},res=>{res.resume();res.on("end",()=>ok(res.statusCode!));});req.on("error",fail);req.end();
 });
 try{
   assert.equal(await call("/app/clients"),200);
   assert.equal(await call("/app/clients",{authorization:"Bearer fixture"}),403);
   assert.equal(await call("/app/users",{},"POST"),404);
   assert.equal(await call("/admin"),404);
   assert.equal(forwarded,1);
 }finally{await app.close();}
});
test("runtime config rejects unrelated secrets and requires the exact owner membership",()=>{
 const subject="11111111-1111-4111-8111-111111111111";
 const membership={workspaceId:"mobility-owner",ownerSubject:subject,members:[{subject,role:"owner",enabled:true}]};
 assert.equal(parseWebRuntimeConfig(JSON.stringify({clientSecret:"a".repeat(64),membership})).clientSecret,"a".repeat(64));
 assert.throws(()=>parseWebRuntimeConfig(JSON.stringify({clientSecret:"a".repeat(64),membership,googleCredential:"fixture"})));
 assert.throws(()=>parseWebRuntimeConfig(JSON.stringify({clientSecret:"a".repeat(64),membership:{...membership,members:[]}})));
 assert.equal(parseProxyConfig(JSON.stringify({profile:"status",callback:cb})).profile,"status");
 assert.equal(parseProxyConfig(JSON.stringify({profile:"status-web",callback:cb})).profile,"status-web");
 assert.throws(()=>parseProxyConfig(JSON.stringify({profile:"web-only",callback:cb})));
});

test("real loopback proxy preserves login transaction cookie and exact callback state",async()=>{
 const subject="11111111-1111-4111-8111-111111111111";
 const policy=new WebAccessPolicy({workspaceId:"mobility-owner",ownerSubject:subject,members:[{subject,role:"owner",enabled:true}]});
 const now=Date.now(),categories:string[]=[];
 let exchanges=0;
 const sessions=new WebSessions(policy,{exchange:async()=>{exchanges++;return "fixture-access";},introspect:async()=>({active:true,iss:WEB_ISSUER,sub:subject,client_id:WEB_CLIENT,aud:WEB_CLIENT,scope:"openid",exp:Math.floor(now/1000)+120})},()=>now);
 const unused=()=>{throw Error("UNEXPECTED_CRM_READ");};
 const web=await startPrivateWebLab({policy,sessions,reader:{dashboard:unused,listClients:unused,listOpportunities:unused,listInventory:unused},port:18087,now:()=>now,onDiagnostic:c=>categories.push(c)});
 try{
   const proxy=await startConnectionProxy({callback:cb,web:true,loadCa:async()=>{throw Error("UNEXPECTED_ISSUER");}});
   const call=(path:string,cookie?:string)=>new Promise<{status:number;headers:import("node:http").IncomingHttpHeaders;body:string}>((ok,fail)=>{
     const req=request("http://127.0.0.1:"+proxy.port+path,{headers:{host:new URL(WEB_ORIGIN).host,...(cookie?{cookie}:{})}},res=>{
       const chunks:Buffer[]=[];res.on("data",v=>chunks.push(Buffer.from(v)));res.on("error",fail);res.on("end",()=>ok({status:res.statusCode!,headers:res.headers,body:Buffer.concat(chunks).toString("utf8")}));
     });req.on("error",fail);req.end();
   });
   try{
     const login=await call("/app/login");assert.equal(login.status,303);
     const state=new URL(login.headers.location!).searchParams.get("state")!;
     const cookie=login.headers["set-cookie"]![0].split(";")[0];
     const callback=new URLSearchParams({state,session_state:subject,iss:WEB_ISSUER,code:subject+"."+subject+"."+subject});
     assert.equal((await call("/app/callback?"+callback)).status,503);
     assert.deepEqual(categories,["LOGIN_INVALID_COOKIE"]);
     assert.equal(exchanges,0);
     const mixed="KEYCLOAK_SESSION=fixture; "+cookie;
     const done=await call("/app/callback?"+callback,mixed);
     assert.equal(done.status,303);assert.equal(exchanges,1);
     const session=done.headers["set-cookie"]!.find(s=>s.startsWith("__Host-mobility-session="))!.split(";")[0];
     const page=await call("/app",session+"; KEYCLOAK_SESSION=fixture");
     assert.equal(page.status,303);assert.equal(page.headers.location,"/app/dashboard");assert.equal(page.headers["referrer-policy"],"no-referrer");
     assert.equal((await call("/app/callback?"+callback,mixed)).status,503);
     assert.deepEqual(categories,["LOGIN_INVALID_COOKIE","LOGIN_PENDING_MISSING"]);
     assert.equal(exchanges,1);
   }finally{await proxy.close();}
 }finally{await web.close();}
});

test("opt-in runtime staff membership cannot override bootstrap owner",()=>{
 const subject="11111111-1111-4111-8111-111111111111",staff="22222222-2222-4222-8222-222222222222";
 const membership={workspaceId:"mobility-owner",ownerSubject:subject,members:[{subject,role:"owner",enabled:true}]};
 const raw=JSON.stringify({clientSecret:"a".repeat(64),membership});
 const now=Date.now();
 const claims={active:true,iss:WEB_ISSUER,sub:staff,client_id:WEB_CLIENT,aud:WEB_CLIENT,scope:"openid",exp:Math.floor(now/1000)+120};
 assert.equal(parseWebRuntimeConfig(raw).policy.authorize(claims,now),null);
 assert.equal(parseWebRuntimeConfig(raw,owner=>{assert.equal(owner,subject);return [{subject:staff,role:"commercial",enabled:true}];}).policy.authorize(claims,now)?.role,"commercial");
 assert.equal(parseWebRuntimeConfig(raw,()=>[{subject,role:"reader",enabled:true},{subject:staff,role:"commercial",enabled:true}]).policy.authorize(claims,now),null);
 assert.equal(selectRoute("POST","/app/users",cb,true,true),null);
 assert.equal(selectRoute("POST","/app/users",cb,true,true,true)?.target,"web");
 assert.equal(selectRoute("POST","/app/users?x=1",cb,true,true,true),null);
});
