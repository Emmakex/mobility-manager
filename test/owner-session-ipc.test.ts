// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {WebAccessPolicy,WEB_ISSUER,WEB_CLIENT} from "../src/auth/web-access.ts";
import {WebSessions} from "../src/auth/web-sessions.ts";
import {createOwnerSessionAuthority,createOwnerSessionResolver} from "../src/auth/owner-session-ipc.ts";

test("private owner resolver follows actual session authority and fails closed",async()=>{
 const owner="11111111-1111-4111-8111-111111111111",reader="22222222-2222-4222-8222-222222222222";
 let now=Date.parse("2026-01-01T10:00:00Z"),active=true;
 const policy=new WebAccessPolicy({workspaceId:"mobility-owner",ownerSubject:owner,members:[{subject:owner,role:"owner",enabled:true},{subject:reader,role:"reader",enabled:true}]});
 const sessions=new WebSessions(policy,{
  exchange:async code=>code,
  introspect:async token=>({active,iss:WEB_ISSUER,client_id:WEB_CLIENT,aud:WEB_CLIENT,sub:token==="owner-code"?owner:reader,exp:Math.floor(now/1000)+120,scope:"openid"})
 },()=>now);
 async function login(code:string){
  const pending=sessions.begin();
  return sessions.complete(pending.cookie,new URL(pending.location).searchParams.get("state"),code,WEB_ISSUER);
 }
 const dir=await mkdtemp(join(tmpdir(),"mobility-owner-ipc-")),socketPath=join(dir,"owner.sock");
 const server=createOwnerSessionAuthority({sessions,policy,now:()=>now});
 try{
  await new Promise<void>((ok,fail)=>{server.once("error",fail);server.listen(socketPath,ok);});
  const resolve=createOwnerSessionResolver({ownerSubject:owner,socketPath,now:()=>now});
  const wrongOwner=createOwnerSessionResolver({ownerSubject:reader,socketPath,now:()=>now});
  const id=await login("owner-code"),other=await login("reader-code");
  assert.deepEqual(await resolve(id),{subject:owner,workspaceId:"mobility-owner",role:"owner",expiresAt:now+120000});
  assert.equal(await resolve(other),null);
  assert.equal(await wrongOwner(id),null);
  assert.equal(await resolve("invalid"),null);
  assert.equal(await resolve("a".repeat(43)),null);
  sessions.logout(id);
  assert.equal(await resolve(id),null);
  const revoked=await login("owner-code");
  active=false;
  assert.equal(await resolve(revoked),null);
  active=true;
  const expired=await login("owner-code");
  now+=120001;
  assert.equal(await resolve(expired),null);
 }finally{
  await new Promise<void>(ok=>server.close(()=>ok()));
  await rm(dir,{recursive:true,force:true});
 }
 assert.equal(await createOwnerSessionResolver({ownerSubject:owner,socketPath,now:()=>now})("a".repeat(43)),null);
});
