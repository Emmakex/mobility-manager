// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,mkdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomBytes} from "node:crypto";
import {WebAccessPolicy,WEB_ISSUER,WEB_CLIENT} from "../src/auth/web-access.ts";
import {WebSessions} from "../src/auth/web-sessions.ts";
import {createOwnerSessionAuthority} from "../src/auth/owner-session-ipc.ts";
import {createRestrictedClientReviewWorker} from "../src/crm/restricted-client-review-worker.ts";
import {createClientReviewSocketAdapter} from "../src/crm/client-review-socket-adapter.ts";
import {ClientOperationJournal} from "../src/crm/client-operation-journal.ts";
import {HEADERS} from "../src/crm/schema.ts";

test("integrated private review: real session, explicit confirmation, one synthetic write",async()=>{
 const owner="11111111-1111-4111-8111-111111111111";
 const policy=new WebAccessPolicy({workspaceId:"mobility-owner",ownerSubject:owner,members:[{subject:owner,role:"owner",enabled:true}]});
 const sessions=new WebSessions(policy,{exchange:async()=> "fixture-token",introspect:async()=>({active:true,iss:WEB_ISSUER,client_id:WEB_CLIENT,aud:WEB_CLIENT,sub:owner,exp:Math.floor(Date.now()/1000)+120,scope:"openid"})});
 const login=sessions.begin(),session=await sessions.complete(login.cookie,new URL(login.location).searchParams.get("state"),"fixture-code",WEB_ISSUER);
 const root=await mkdtemp(join(tmpdir(),"mobility-integrated-review-"));
 const ownerSocketPath=join(root,"owner.sock"),reviewSocketPath=join(root,"review.sock"),journalPath=join(root,"journal");
 await mkdir(journalPath,{mode:0o700});
 const journal=new ClientOperationJournal(journalPath,randomBytes(32));
 const rows:string[][]=[[...HEADERS.Clientes]];
 let tokens=0,writes=0,locked=false,custody=true;
 const authority=createOwnerSessionAuthority({sessions,policy});
 const worker=createRestrictedClientReviewWorker({
  ownerSubject:owner,ownerSocketPath,journal,workbookId:"fixture_workbook_123456789",
  readGrid:async()=>({source:"google-sheets",asOf:new Date().toISOString(),rowCount:301,rows:structuredClone(rows)}),
  withExclusiveWriter:async<T>(fn:()=>Promise<T>)=>{assert.equal(locked,false);locked=true;try{return await fn();}finally{locked=false;}},
  verifyCustody:async()=>locked&&custody,
  createWriterToken:()=>async()=>{assert.equal(locked,true);tokens++;return "fixture-token-value-123456";},
  fetcher:async(url,init)=>{
   assert.equal(locked,true);assert.equal(url,"https://sheets.googleapis.com/v4/spreadsheets/fixture_workbook_123456789/values:batchUpdate");
   const body=JSON.parse(String(init?.body));assert.equal(body.valueInputOption,"RAW");
   assert.deepEqual(body.data.map((x:{range:string})=>x.range),["'Clientes'!A2","'Clientes'!B2","'Clientes'!D2","'Clientes'!H2"]);
   const values=body.data.map((x:{values:string[][]})=>x.values[0][0]);
   rows.push([values[0],values[1],"",values[2],"","","",values[3]]);writes++;
   return new Response("{}",{status:200});
  }
 });
 try{
  await new Promise<void>((ok,fail)=>{authority.once("error",fail);authority.listen(ownerSocketPath,ok);});
  await new Promise<void>((ok,fail)=>{worker.once("error",fail);worker.listen(reviewSocketPath,ok);});
  const adapter=createClientReviewSocketAdapter(reviewSocketPath),currentOwner=()=>sessions.principal(session);
  const p=await currentOwner();assert.ok(p);
  const csrf=await adapter.begin(p,session);
  const form=new URLSearchParams({action:"create",csrf,name:"Cliente fixture",line:"Ambas"}).toString();
  const review=await adapter.submit(form,session,currentOwner);
  assert.equal(review.kind,"review");assert.equal(tokens,0);assert.equal(writes,0);
  if(review.kind!=="review")throw Error("expected review");
  const confirm=new URLSearchParams({action:"confirm",csrf:review.csrf}).toString();
  const result=await adapter.submit(confirm,session,currentOwner);
  assert.equal(result.kind,"outcome");
  if(result.kind!=="outcome")throw Error("expected outcome");
  assert.equal(result.outcome.transport,"acknowledged");assert.equal(result.outcome.observation,"expected-state-observed");
  assert.equal(journal.auditQuiescent().reviewRequired,0);
  await assert.rejects(adapter.submit(confirm,session,currentOwner));assert.equal(tokens,1);assert.equal(writes,1);
  custody=false;
  const next=await adapter.begin(p,session);
  const review2=await adapter.submit(new URLSearchParams({action:"create",csrf:next,name:"Segundo fixture",line:"Ambas"}).toString(),session,currentOwner);
  assert.equal(review2.kind,"review");
  if(review2.kind!=="review")throw Error("expected review");
  await assert.rejects(adapter.submit(new URLSearchParams({action:"confirm",csrf:review2.csrf}).toString(),session,currentOwner));
  assert.equal(tokens,1);assert.equal(writes,1);
  sessions.logout(session);
  await assert.rejects(async()=>adapter.begin(p,session));
 }finally{
  await Promise.all([new Promise<void>(ok=>worker.close(()=>ok())),new Promise<void>(ok=>authority.close(()=>ok()))]);
  await rm(root,{recursive:true,force:true});
 }
});
