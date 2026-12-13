// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {request} from "node:http";
import {StaffEnrollmentController,type EnrollmentPorts} from "../src/auth/staff-enrollment.ts";
import {createStaffEnrollmentWorker} from "../src/auth/staff-enrollment-ipc.ts";
import {createStaffEnrollmentSocketAdapter} from "../src/auth/staff-enrollment-socket-adapter.ts";
import {parseStaffEnrollmentView} from "../src/auth/staff-enrollment-view.ts";
import type {WebPrincipal} from "../src/auth/web-access.ts";
const owner="11111111-1111-4111-8111-111111111111",staff="22222222-2222-4222-8222-222222222222",session="a".repeat(43);
test("staff Unix worker verifies session, review and one-time result independently",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"mobility-staff-ipc-")),socketPath=join(dir,"staff.sock");
 let principal:WebPrincipal|null={subject:owner,workspaceId:"mobility-owner",role:"owner",expiresAt:Date.now()+120000};
 const events:string[]=[];
 let writes=0,secret="";
 const ports:EnrollmentPorts={
  exclusive:async fn=>fn(),audit:async e=>{assert.equal("password" in e,false);events.push(e.stage);},
  createDisabled:async(input,password)=>{assert.equal(input.role,"commercial");writes++;secret=password;return staff;},
  addMembership:async m=>{assert.equal(m.subject,staff);},
  enableNew:async id=>{assert.equal(id,staff);}
 };
 const server=createStaffEnrollmentWorker({
  controller:new StaffEnrollmentController(owner,ports),
  resolveOwner:async s=>s===session?principal:null
 });
 try{
  await new Promise<void>((ok,fail)=>{server.once("error",fail);server.listen(socketPath,ok);});
  const send=(value:unknown,path="/staff-enrollment")=>new Promise<{status:number|undefined;body:string}>((ok,fail)=>{
   const body=JSON.stringify(value);
   const req=request({socketPath,path,method:"POST",headers:{host:"mobility-staff-enrollment","content-type":"application/json","content-length":Buffer.byteLength(body)}},res=>{
    const chunks:Buffer[]=[];res.on("data",c=>chunks.push(c));res.on("error",fail);res.on("end",()=>ok({status:res.statusCode,body:Buffer.concat(chunks).toString()}));
   });req.on("error",fail);req.end(body);
  });
  assert.equal((await send({action:"begin",session,role:"owner"})).status,400);
  assert.equal((await send({action:"begin",session:"b".repeat(43)})).status,403);
  assert.equal((await send({action:"begin",session},"/other")).status,404);
  principal={...principal!,role:"admin"};
  assert.equal((await send({action:"begin",session})).status,403);
  principal={...principal,role:"owner"};
  const adapter=createStaffEnrollmentSocketAdapter(socketPath);
  const csrf=await adapter.begin(principal,session);
  const form=new URLSearchParams({action:"create",csrf,firstName:"Fixture",lastName:"Employee",email:"staff@example.invalid",role:"commercial"}).toString();
  const review=await adapter.submit(form,session,async()=>principal);
  if(review.kind!=="review")throw Error("review expected");
  assert.equal(writes,0);assert.deepEqual(events,[]);
  const confirm=new URLSearchParams({action:"confirm",csrf:review.csrf}).toString();
  principal=null;
  assert.equal((await send({action:"submit",session,form:confirm})).status,403);
  assert.equal(writes,0);
  principal={subject:owner,workspaceId:"mobility-owner",role:"owner",expiresAt:Date.now()+120000};
  const result=await adapter.submit(confirm,session,async()=>principal);
  if(result.kind!=="created")throw Error("created expected");
  assert.equal(result.password,secret);assert.equal(writes,1);
  assert.deepEqual(events,["intent","disabled-created","membership-added","enabled"]);
  const replay=await send({action:"submit",session,form:confirm});
  assert.equal(replay.status,400);assert.equal(replay.body,'{"error":"STAFF_UNAVAILABLE"}');assert.equal(writes,1);
 }finally{await new Promise<void>(ok=>server.close(()=>ok()));await rm(dir,{recursive:true,force:true});}
});
test("staff view strictly rejects extra private properties and invalid secrets",()=>{
 const input={firstName:"Fixture",lastName:"Employee",email:"staff@example.invalid",role:"commercial"};
 const result={kind:"created",subject:staff,input,password:"a".repeat(32)+"!Aa7",requestId:owner};
 assert.deepEqual(parseStaffEnrollmentView(result),result);
 assert.throws(()=>parseStaffEnrollmentView({...result,providerToken:"fixture"}));
 assert.throws(()=>parseStaffEnrollmentView({...result,password:"bad"}));
 assert.throws(()=>parseStaffEnrollmentView({...result,input:{...input,role:"owner"}}));
});
