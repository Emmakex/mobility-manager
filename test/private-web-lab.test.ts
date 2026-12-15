import test from "node:test";
import assert from "node:assert/strict";
import {request} from "node:http";
import {createHash} from "node:crypto";
import {WebAccessPolicy,WEB_ISSUER,WEB_CLIENT,WEB_CALLBACK,WEB_ORIGIN} from "../src/auth/web-access.ts";
import {WebSessions} from "../src/auth/web-sessions.ts";
import {startPrivateWebLab} from "../src/runtime/private-web-lab.ts";
import {DASHBOARD_LABELS} from "../src/crm/schema.ts";
const owner="11111111-1111-4111-8111-111111111111",commercial="22222222-2222-4222-8222-222222222222",reader="33333333-3333-4333-8333-333333333333",disabled="44444444-4444-4444-8444-444444444444";
const config={workspaceId:"mobility-owner",ownerSubject:owner,members:[{subject:owner,role:"owner",enabled:true},{subject:commercial,role:"commercial",enabled:true},{subject:reader,role:"reader",enabled:true},{subject:disabled,role:"admin",enabled:false}]};
const now=Date.parse("2026-01-01T10:00:00.000Z"),asOf=new Date(now).toISOString();
const claims=(sub:string)=>({active:true,iss:WEB_ISSUER,sub,client_id:WEB_CLIENT,aud:WEB_CLIENT,scope:"openid",exp:now/1000+120});
test("web roles are bound to trusted membership, never token roles; MCP and disabled users denied",()=>{
 const p=new WebAccessPolicy(config),c=p.authorize({...claims(commercial),role:"owner"},now)!;
 assert.equal(c.role,"commercial");assert.equal(p.permits(c,"clients",now),true);assert.equal(p.permits(c,"users",now),false);assert.equal(p.permits(c,"finance",now),false);
 assert.equal(p.authorize(claims(disabled),now),null);
 for(const extra of [{client_id:"mobility-chatgpt"},{aud:"https://mobility.kairoseth.com/mcp"},{iss:"https://other.invalid"},{exp:now/1000},{nbf:now/1000+1},{scope:"mobility:read"},{active:false}])assert.equal(p.authorize({...claims(owner),...extra},now),null);
 assert.throws(()=>new WebAccessPolicy({...config,members:[...config.members,{subject:"55555555-5555-4555-8555-555555555555",role:"owner",enabled:true}]}));
});
test("PKCE, issuer, state, cookie binding, replay, revocation and expiry",async()=>{
 let time=now,active=true,exchanges=0;
 const p=new WebAccessPolicy(config);
 let verifier="";
 const s=new WebSessions(p,{exchange:async(_,v)=>{exchanges++;verifier=v;return "fixture-token";},introspect:async()=>({...claims(owner),active})},()=>time);
 const a=s.begin(),q=new URL(a.location).searchParams;
 assert.equal(q.get("client_id"),WEB_CLIENT);assert.equal(q.get("redirect_uri"),WEB_CALLBACK);assert.equal(q.get("code_challenge_method"),"S256");
 assert.equal(q.get("scope"),"openid");
 await assert.rejects(s.complete(a.cookie,"a".repeat(43),"fixture-code",WEB_ISSUER));
 await assert.rejects(s.complete(a.cookie,q.get("state"),"fixture-code","https://other.invalid"));
 const token=await s.complete(a.cookie,q.get("state"),"fixture-code",WEB_ISSUER);
 assert.equal(createHash("sha256").update(verifier).digest("base64url"),q.get("code_challenge"));
 assert.equal(exchanges,1);await assert.rejects(s.complete(a.cookie,q.get("state"),"fixture-code",WEB_ISSUER));
 assert.equal((await s.principal(token))?.role,"owner");
 active=false;assert.equal(await s.principal(token),null);active=true;assert.equal(await s.principal(token),null);
 const b=s.begin();time+=300001;await assert.rejects(s.complete(b.cookie,new URL(b.location).searchParams.get("state"),"fixture-code",WEB_ISSUER));
});
test("private HTTP surface denies anonymous and unauthorized access; owner/commercial role separation, escaping and local logout",async()=>{
 const p=new WebAccessPolicy(config);
 let tokenSubject= commercial,reads=0;
 const s=new WebSessions(p,{exchange:async()=> "fixture-token",introspect:async()=>claims(tokenSubject)},()=>now);
 const dash={source:"google-sheets",asOf,actualResultsAvailable:true,currency:"EUR",taxBasis:"net-of-VAT",metrics:DASHBOARD_LABELS.map(label=>({label,transport:0,automotive:0,total:0})),financial:["Transportes","Automoción","Común","TOTAL"].map(line=>({line,revenueCents:0,directCostCents:0,directMarginCents:0,overheadCents:0,operatingEstimateCents:0})),inventoryCount:0,capacityPerTab:300,warnings:["Only formula sentinel presence checked","Snapshot spans multiple requests; concurrent edits may affect consistency","Operating result excludes tax, depreciation and owner remuneration"]};
 const app=await startPrivateWebLab({policy:p,sessions:s,reader:{dashboard:async()=>dash,listClients:async()=>{reads++;return {source:"google-sheets",asOf,total:1,nextOffset:null,rows:[{id:"CLI-1",name:"<script>Fixture</script>",line:"Transportes",state:"Activo"}]};},listOpportunities:async()=>({source:"google-sheets",asOf,total:0,nextOffset:null,rows:[]}),listInventory:async()=>({source:"google-sheets",asOf,total:0,nextOffset:null,rows:[]})},now:()=>now});
 const call=(path:string,cookie?:string,method="GET",origin?:string)=>new Promise<{status:number;headers:import("node:http").IncomingHttpHeaders;body:string}>((ok,fail)=>{
   const req=request(app.url+path,{method,headers:{host:new URL(WEB_ORIGIN).host,...(cookie?{cookie}:{}),...(origin?{origin}:{})}},res=>{
    const chunks:Buffer[]=[];res.on("data",v=>chunks.push(Buffer.from(v)));res.on("end",()=>ok({status:res.statusCode!,headers:res.headers,body:Buffer.concat(chunks).toString("utf8")}));res.on("error",fail);
   });req.on("error",fail);req.end();
 });
 async function login(){
   const a=await call("/app/login");assert.equal(a.status,303);assert.equal(a.headers["referrer-policy"],"no-referrer");
   const state=new URL(a.headers.location!).searchParams.get("state")!;
   const cookie=a.headers["set-cookie"]![0].split(";")[0];
   const q=new URLSearchParams({code:"fixture-code",state,iss:WEB_ISSUER,session_state:"opaque-session.state_ABC-0123"});
   assert.equal((await call("/app/callback?"+q+"&session_state=duplicate",cookie)).status,503);
   assert.equal((await call("/app/callback?"+q+"&unknown=fixture",cookie)).status,503);
   const invalid=new URLSearchParams(q);invalid.set("session_state","bad\nstate");
   assert.equal((await call("/app/callback?"+invalid,cookie)).status,503);
   invalid.set("session_state","x".repeat(1025));
   assert.equal((await call("/app/callback?"+invalid,cookie)).status,503);
   invalid.set("session_state","");
   assert.equal((await call("/app/callback?"+invalid,cookie)).status,503);
   const c=await call("/app/callback?"+q,cookie);assert.equal(c.status,303);assert.equal(c.headers["referrer-policy"],"no-referrer");
   assert.match(c.headers["set-cookie"]![1],/Secure; HttpOnly; SameSite=Strict/);
   return c.headers["set-cookie"]![1].split(";")[0];
 }
 try{
   assert.equal((await call("/app/clients")).status,401);assert.equal(reads,0);
   const anon=await call("/app");assert.match(anon.body,/Iniciar sesión/);assert.equal(anon.headers["referrer-policy"],"no-referrer");
   const staff=await login();
   const home=await call("/app",staff);assert.equal(home.status,303);assert.equal(home.headers.location,"/app/clients");
   const view=await call("/app/clients",staff);assert.equal(view.status,200);assert.equal(view.headers["referrer-policy"],"same-origin");assert.match(view.body,/&lt;script&gt;Fixture&lt;\/script&gt;/);assert.doesNotMatch(view.body,/<script>/);assert.equal(reads,1);assert.match(view.body,/aria-current="page"/);assert.doesNotMatch(view.body,/href="\/app\/finance"/);assert.doesNotMatch(view.body,/href="\/app\/users"/);
   assert.equal((await call("/app/users",staff)).status,403);assert.equal((await call("/app/finance",staff)).status,403);
   assert.equal((await call("/app/logout",staff,"POST","https://other.invalid")).status,403);
   assert.equal((await call("/app/logout",staff,"POST","null")).status,403);
   assert.equal((await call("/app/logout",staff,"POST")).status,403);
   assert.equal((await call("/app/clients",staff)).status,200);
   const out=await call("/app/logout",staff,"POST",WEB_ORIGIN);assert.equal(out.status,303);assert.equal(out.headers.location,"/app");assert.match(out.headers["set-cookie"]![0],/Max-Age=0/);assert.equal(out.headers["referrer-policy"],"no-referrer");
   assert.equal((await call("/app/clients",staff)).status,401);
   tokenSubject=owner;const admin=await login();
   const ownerHome=await call("/app",admin);assert.equal(ownerHome.status,303);assert.equal(ownerHome.headers.location,"/app/dashboard");
   const users=await call("/app/users",admin);
   assert.equal(users.status,200);assert.equal(users.headers["cache-control"],"no-store");assert.match(users.body,/Directorio de usuarios/);assert.match(users.body,/Tu cuenta/);assert.match(users.body,/Estado configurado/);assert.match(users.body,/Deshabilitada/);assert.match(users.body,/no el estado de las cuentas o sesiones en Keycloak/);
   const mainDirectory=users.body.split('<details class="notice membership-technical">')[0];
   assert.match(mainDirectory,/Empleado 1/);
   assert.doesNotMatch(mainDirectory,/Referencia de identidad|Cuenta configurada/);
   assert.match(users.body,/Referencias técnicas de identidad/);
   for(const subject of [owner,commercial,reader,disabled]){assert.ok(users.body.includes(subject));assert.ok(!mainDirectory.includes(subject));}
   assert.doesNotMatch(users.body,/fixture-token|Google Sheets/);
   assert.equal((await call("/app/users",admin,"POST",WEB_ORIGIN)).status,404);
   const denied=await call("/app/users");assert.equal(denied.status,401);assert.ok(!denied.body.includes(owner));
   tokenSubject=commercial;const another=await login();const deniedStaff=await call("/app/users",another);assert.equal(deniedStaff.status,403);assert.ok(!deniedStaff.body.includes(owner));
   tokenSubject=owner;
   const dashboard=await call("/app/dashboard",admin);assert.equal(dashboard.status,200);assert.match(dashboard.body,/Indicadores de actividad/);assert.match(dashboard.body,/Áreas de negocio/);assert.match(dashboard.body,/Google Sheets/);assert.doesNotMatch(dashboard.body,/Solo lectura \(laboratorio\)/);assert.equal((await call("/app/finance",admin)).status,200);
 }finally{await app.close();}
});

test("membership directory is owner-only, immutable and projects configured effective access",()=>{
 const p=new WebAccessPolicy(config),own=p.authorize(claims(owner),now)!;
 const members=p.membershipDirectory(own,now);
 assert.equal(members.length,4);assert.equal(members[0].subject,owner);assert.equal(members[0].self,true);
 assert.deepEqual(members.find(m=>m.subject===commercial)?.modules,["clients","opportunities"]);
 assert.deepEqual(members.find(m=>m.subject===disabled)?.modules,[]);
 assert.equal(members.find(m=>m.subject===disabled)?.enabled,false);
 assert.ok(Object.isFrozen(members)&&members.every(m=>Object.isFrozen(m)&&Object.isFrozen(m.modules)));
 const staff=p.authorize(claims(commercial),now)!;
 assert.throws(()=>p.membershipDirectory(staff,now));
 assert.throws(()=>p.membershipDirectory({...staff,role:"owner"},now));
 assert.throws(()=>p.membershipDirectory(own,own.expiresAt));
 assert.throws(()=>p.membershipDirectory({...own,workspaceId:"other"} as unknown as typeof own,now));
});
