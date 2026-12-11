// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {request} from "node:http";
import {createClientReviewWorker} from "../src/crm/client-review-ipc.ts";
import {createClientReviewSocketAdapter} from "../src/crm/client-review-socket-adapter.ts";
import {parseClientReviewView} from "../src/crm/client-review-view.ts";
import type {WebPrincipal} from "../src/auth/web-access.ts";

test("isolated Unix review worker rejects caller claims, invalid sessions and non-owner",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"mobility-review-ipc-"));
 const socketPath=join(dir,"review.sock"),session="a".repeat(43),now=1000;
 let principal:WebPrincipal|null={subject:"11111111-1111-4111-8111-111111111111",workspaceId:"mobility-owner",role:"owner",expiresAt:2000};
 let begins=0,submits=0;
 const server=createClientReviewWorker({
  now:()=>now,resolveOwner:async s=>s===session?principal:null,
  controller:{
   begin:(p,s)=>{assert.equal(p.role,"owner");assert.equal(s,session);begins++;return "b".repeat(43);},
   submit:async()=>{submits++;throw Error("fixture-private-value");}
  }
 });
 try{
  await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(socketPath,resolve);});
  const send=(value:unknown,path="/client-review",method="POST")=>new Promise<{status:number|undefined;body:string}>((resolve,reject)=>{
   const body=JSON.stringify(value);
   const req=request({socketPath,path,method,headers:{host:"mobility-client-review","content-type":"application/json","content-length":Buffer.byteLength(body)}},res=>{
    const chunks:Buffer[]=[];res.on("data",c=>chunks.push(c));res.on("error",reject);res.on("end",()=>resolve({status:res.statusCode,body:Buffer.concat(chunks).toString()}));
   });req.on("error",reject);req.end(body);
  });
  assert.equal((await send({action:"begin",session,role:"owner"})).status,400);
  assert.equal((await send({action:"begin",session:"c".repeat(43)})).status,403);
  principal={...principal!,role:"admin"};
  assert.equal((await send({action:"begin",session})).status,403);
  principal={...principal,role:"owner",expiresAt:now};
  assert.equal((await send({action:"begin",session})).status,403);
  principal={...principal,expiresAt:2000};
  assert.equal((await send({action:"begin",session},"/other")).status,404);
  assert.equal(begins,0);
  const ok=await send({action:"begin",session});
  assert.equal(ok.status,200);assert.deepEqual(JSON.parse(ok.body),{csrf:"b".repeat(43)});
  const failure=await send({action:"submit",session,form:"fixture"});
  assert.equal(failure.status,400);assert.equal(failure.body,'{"error":"REVIEW_UNAVAILABLE"}');
  assert.equal(begins,1);assert.equal(submits,1);
  const adapter=createClientReviewSocketAdapter(socketPath);
  principal={...principal!,expiresAt:Date.now()+60000};
  assert.equal(await adapter.begin(principal,session),"b".repeat(43));
  await assert.rejects(async()=>adapter.begin({...principal!,role:"reader"},session),/OWNER_REQUIRED/);
  await assert.rejects(adapter.submit("fixture",session,async()=>principal),/REVIEW_IPC_UNAVAILABLE/);
  assert.equal(begins,2);assert.equal(submits,2);
 }finally{
  await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(dir,{recursive:true,force:true});
 }
});

test("review view removes internal plan metadata and rejects invalid operation labels",()=>{
 const raw={kind:"review",csrf:"a".repeat(43),plan:{context:{actorId:"fixture"},fingerprint:"private",changes:[{field:"Nombre o empresa",before:null,after:"Cliente fixture"}]}};
 assert.deepEqual(parseClientReviewView(raw),{kind:"review",csrf:"a".repeat(43),plan:{changes:[{field:"Nombre o empresa",before:null,after:"Cliente fixture"}]}});
 assert.throws(()=>parseClientReviewView({...raw,plan:{changes:[{field:"Notas",before:null,after:"fixture"}]}}));
});
