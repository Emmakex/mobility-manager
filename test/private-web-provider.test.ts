import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {createPrivateWebProvider} from "../src/auth/private-web-provider.ts";
import {WebAccessPolicy,WEB_ISSUER,WEB_CLIENT,WEB_CALLBACK} from "../src/auth/web-access.ts";
import {WebSessions} from "../src/auth/web-sessions.ts";
const owner="11111111-1111-4111-8111-111111111111";
const policy=new WebAccessPolicy({workspaceId:"mobility-owner",ownerSubject:owner,members:[{subject:owner,role:"owner",enabled:true}]});
const base=Date.parse("2026-01-01T10:00:00.000Z");
function claims(exp:number,extra:Record<string,unknown>={}){
 return {active:true,iss:WEB_ISSUER,sub:owner,client_id:WEB_CLIENT,aud:WEB_CLIENT,scope:"openid",exp:Math.floor(exp/1000),...extra};
}
async function login(s:WebSessions){
 const a=s.begin();
 return s.complete(a.cookie,new URL(a.location).searchParams.get("state"),"fixture-code",WEB_ISSUER);
}
test("private provider sends only fixed exchanges, refresh and introspection with fresh TLS trust",async()=>{
 const root=mkdtempSync(join(tmpdir(),"mobility-web-provider-"));
 try{
  execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-keyout",join(root,"key.pem"),"-out",join(root,"ca.pem"),"-days","1","-subj","/CN=fixture","-addext","subjectAltName=IP:127.0.0.1"],{stdio:"ignore"});
  const ca=readFileSync(join(root,"ca.pem"),"utf8");
  let trust=ca,loads=0;
  const calls:{endpoint:string;params:URLSearchParams}[]=[];
  const provider=createPrivateWebProvider({clientSecret:"a".repeat(64),loadCa:async()=>{loads++;return trust;}},async input=>{
   assert.equal(input.ca,ca);
   assert.equal(input.authorization,"Basic "+Buffer.from(WEB_CLIENT+":"+"a".repeat(64)).toString("base64"));
   calls.push({endpoint:input.endpoint,params:new URLSearchParams(input.body)});
   return input.endpoint==="token"?{access_token:"fixture-access",refresh_token:"fixture-refresh",token_type:"Bearer",expires_in:120}:{active:true};
  });
  assert.deepEqual(await provider.exchange("fixture-code","b".repeat(43)),{accessToken:"fixture-access",refreshToken:"fixture-refresh"});
  assert.equal(calls[0].params.get("redirect_uri"),WEB_CALLBACK);
  assert.equal(calls[0].params.get("grant_type"),"authorization_code");
  assert.equal(calls[0].params.get("code_verifier"),"b".repeat(43));
  await provider.refresh("fixture-refresh");
  assert.equal(calls[1].params.get("grant_type"),"refresh_token");
  assert.equal(calls[1].params.get("refresh_token"),"fixture-refresh");
  assert.deepEqual(await provider.introspect("fixture-access"),{active:true});
  assert.equal(calls[2].endpoint,"token/introspect");assert.equal(loads,3);
  trust="invalid";await assert.rejects(provider.introspect("fixture-access"),/WEB_PROVIDER_UNAVAILABLE/);assert.equal(calls.length,3);
 }finally{rmSync(root,{recursive:true,force:true});}
});
test("expired access renews once across concurrent requests, rotates refresh token and respects hard deadline",async()=>{
 let time=base,refreshes=0,exp=base+120000;
 const s=new WebSessions(policy,{exchange:async()=>({accessToken:"access-0",refreshToken:"refresh-0"}),refresh:async previous=>{
   assert.equal(previous,"refresh-"+refreshes);
   refreshes++;exp=time+120000;
   return {accessToken:"access-"+refreshes,refreshToken:"refresh-"+refreshes};
 },introspect:async()=>claims(exp)},()=>time);
 const cookie=await login(s);
 time+=121000;const out=await Promise.all([s.principal(cookie),s.principal(cookie),s.principal(cookie)]);
 assert.ok(out.every(v=>v?.role==="owner"));assert.equal(refreshes,1);
 time+=121000;assert.equal((await s.principal(cookie))?.subject,owner);assert.equal(refreshes,2);
 time=base+900000;assert.equal(await s.principal(cookie),null);assert.equal(refreshes,2);
});
test("revoked active token is never refreshed and a mismatched renewal fails closed",async()=>{
 let time=base,refreshes=0,active=true;
 const s=new WebSessions(policy,{exchange:async()=>({accessToken:"access",refreshToken:"refresh"}),refresh:async()=>{refreshes++;return {accessToken:"new",refreshToken:"next"};},introspect:async token=>token==="new"?claims(time+120000,{sub:"22222222-2222-4222-8222-222222222222"}):claims(base+120000,{active})},()=>time);
 const first=await login(s);active=false;assert.equal(await s.principal(first),null);
 time=base+121000;assert.equal(await s.principal(first),null);assert.equal(refreshes,0);
 time=base;active=true;const second=await login(s);time+=121000;
 assert.equal(await s.principal(second),null);assert.equal(refreshes,1);
});
test("logout during in-flight refresh prevents session resurrection",async()=>{
 let time=base,release:()=>void=()=>{};
 const wait=new Promise<void>(ok=>{release=ok;});
 const s=new WebSessions(policy,{exchange:async()=>({accessToken:"old",refreshToken:"refresh"}),refresh:async()=>{await wait;return {accessToken:"new",refreshToken:"next"};},introspect:async v=>claims(v==="old"?base+120000:time+120000)},()=>time);
 const cookie=await login(s);time+=121000;
 const pending=s.principal(cookie);s.logout(cookie);release();
 assert.equal(await pending,null);assert.equal(await s.principal(cookie),null);
});
