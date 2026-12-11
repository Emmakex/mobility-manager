import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomBytes} from "node:crypto";
import {ClientOperationJournal} from "../src/crm/client-operation-journal.ts";
import {previewClientOperation} from "../src/crm/client-operation-plan.ts";
import {prepareClientCellWrite} from "../src/crm/client-cell-write.ts";
import {executeReviewedClientWrite,type ClientWritePorts} from "../src/crm/client-write-executor.ts";
import {clientWriteTransport} from "../src/crm/client-write-transport.ts";
import {HEADERS} from "../src/crm/schema.ts";
const at="2026-01-01T10:00:00.000Z",ms=Date.parse(at),owner="11111111-1111-4111-8111-111111111111";
const id="22222222-2222-4222-8222-222222222222";
const context={workspaceId:"mobility-owner",actorId:owner,requestId:id,createdAt:at,expiresAt:"2026-01-01T10:15:00.000Z"};
function fixture(){
 const initial={source:"google-sheets",asOf:at,rowCount:301,rows:[[...HEADERS.Clientes]]};
 const after=structuredClone(initial);after.rows.push(["CLI-1","Cliente fixture","","Ambas","","","","Identificado"]);
 const p=previewClientOperation(context,{source:"google-sheets",asOf:at,rows:[]},{operation:"create",clientId:"CLI-1",name:"Cliente fixture",line:"Ambas"});
 const v=prepareClientCellWrite(p,initial,at);
 const review={kind:"owner-client-write-v1",requestId:id,fingerprint:p.fingerprint,workspaceId:"mobility-owner",reviewerId:owner,gridBefore:v.gridBefore,gridAfter:v.gridAfter,approvedAt:at};
 return {initial,after,p,v,review};
}
for(const mode of ["success","ambiguous-before","ambiguous-after","read-unavailable","stale","wrong-role","lab-approval"] as const){
 test("reviewed write "+mode,async()=>{
  const dir=await mkdtemp(join(tmpdir(),"mobility-client-exec-"));
  try{
   const f=fixture(),key=randomBytes(32),journal=new ClientOperationJournal(dir,key);journal.store(f.p);
   if(mode==="lab-approval"){journal.observeInLab({requestId:id,fingerprint:f.p.fingerprint,decision:"approve-in-lab"},{workspaceId:context.workspaceId,ownerId:owner},{source:"google-sheets",asOf:at,rows:[]},at);}else journal.storeWriteApproval({...f.review,kind:"owner-client-write-v1",workspaceId:"mobility-owner",...(mode==="stale"?{gridBefore:"a".repeat(64)}:{})});
   let reads=0,sends=0,locked=false;
   const o:ClientWritePorts={journal,now:()=>ms,
    currentOwner:async()=>({subject:owner,workspaceId:"mobility-owner",role:mode==="wrong-role"?"commercial":"owner",expiresAt:ms+120000}),
    withExclusiveWriter:async fn=>{assert.equal(locked,false);locked=true;try{return await fn();}finally{locked=false;}},
    readGrid:async()=>{assert.equal(locked,true);reads++;if(reads>1&&mode==="read-unavailable")throw Error("fixture unavailable");return sends&&mode!=="ambiguous-before"?f.after:f.initial;},
    sendOnce:async body=>{assert.equal(locked,true);sends++;assert.deepEqual(body,f.v.body);if(mode.startsWith("ambiguous"))throw Error("fixture timeout");}
   };
   if(["stale","wrong-role","lab-approval"].includes(mode)){await assert.rejects(executeReviewedClientWrite(id,o));assert.equal(sends,0);return;}
   const result=await executeReviewedClientWrite(id,o);assert.equal(sends,1);
   assert.equal(result.transport,mode.startsWith("ambiguous")?"uncertain":"acknowledged");
   assert.equal(result.observation,mode==="read-unavailable"?"unavailable":mode==="ambiguous-before"?"prior-state-observed":"expected-state-observed");
   // New journal instance, same private files: even if pre-state reappears, never retry.
   o.journal=new ClientOperationJournal(dir,key);assert.deepEqual(o.journal.readWriteOutcome(id),result);
   o.readGrid=async()=>f.initial;
   await assert.rejects(executeReviewedClientWrite(id,o));assert.equal(sends,1);
  }finally{await rm(dir,{recursive:true,force:true});}
 });
}
test("network adapter submits only exact RAW client cells once and rejects invalid ranges",async()=>{
 const f=fixture();let calls=0;
 const send=clientWriteTransport({workbookId:"fixture_workbook_123456789",token:async()=>"fixture-token-value-123456",fetcher:async(url,init)=>{
  calls++;assert.equal(url,"https://sheets.googleapis.com/v4/spreadsheets/fixture_workbook_123456789/values:batchUpdate");
  assert.equal(init?.method,"POST");assert.equal(init?.redirect,"error");assert.deepEqual(JSON.parse(String(init?.body)),f.v.body);
  return new Response("{}",{status:200});
 }});
 await send(f.v.body);assert.equal(calls,1);
 for(const range of ["'Contactos'!B2","'Clientes'!C2","'Clientes'!B302","'Clientes'!B1"]){
  const body=structuredClone(f.v.body);body.data[1].range=range;await assert.rejects(send(body));
 }
 assert.equal(calls,1);
});

test("restricted writer requires custody, blocks ambiguous journal and allows only one attempt",async()=>{
 const {restrictedClientWriter}=await import("../src/crm/restricted-client-writer.ts");
 const dir=await mkdtemp(join(tmpdir(),"mobility-restricted-"));
 try{
  const f=fixture(),journal=new ClientOperationJournal(dir,randomBytes(32));
  journal.store(f.p);journal.storeWriteApproval({...f.review,kind:"owner-client-write-v1",workspaceId:"mobility-owner"});
  let tokens=0,sends=0,locked=false,custody=false;
  const options={
   journal,now:()=>ms,workbookId:"fixture_workbook_123456789",
   currentOwner:async()=>({subject:owner,workspaceId:"mobility-owner" as const,role:"owner" as const,expiresAt:ms+120000}),
   withExclusiveWriter:async<T>(fn:()=>Promise<T>)=>{assert.equal(locked,false);locked=true;try{return await fn();}finally{locked=false;}},
   verifyCustody:async()=>{assert.equal(locked,true);return custody;},
   readGrid:async()=>{assert.equal(locked,true);return sends?f.after:f.initial;},
   writerToken:async()=>{assert.equal(locked,true);tokens++;return "fixture-token-value-123456";},
   fetcher:async()=>{assert.equal(locked,true);sends++;throw Error("fixture ambiguous");}
  };
  await assert.rejects(restrictedClientWriter(options)(id),/WRITER_CUSTODY_REQUIRED/);
  assert.equal(tokens,0);
  custody=true;
  const run=restrictedClientWriter(options);
  const outcome=await run(id);
  assert.equal(outcome.transport,"uncertain");assert.equal(outcome.observation,"expected-state-observed");
  await assert.rejects(run(id),/WRITER_ATTEMPT_ALREADY_USED/);
  await assert.rejects(restrictedClientWriter(options)(id),/WRITER_RECONCILIATION_REQUIRED/);
  assert.equal(tokens,1);assert.equal(sends,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
