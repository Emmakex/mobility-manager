// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Offline restore exercise using exclusively synthetic records and keys.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,mkdir,readdir,copyFile,chmod,readFile,writeFile,unlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomBytes} from "node:crypto";
import {ClientOperationJournal} from "../src/crm/client-operation-journal.ts";
import {previewClientOperation} from "../src/crm/client-operation-plan.ts";
import {prepareClientCellWrite} from "../src/crm/client-cell-write.ts";
import {executeReviewedClientWrite} from "../src/crm/client-write-executor.ts";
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

test("offline restored journal preserves intent and blocks ambiguous replay",async()=>{
 const root=await mkdtemp(join(tmpdir(),"mobility-journal-restore-"));
 const key=randomBytes(32), wrong=randomBytes(32);
 try{
  const source=join(root,"source"),restored=join(root,"restored");
  await mkdir(source,{mode:0o700});await mkdir(restored,{mode:0o700});
  const f=fixture(),j=new ClientOperationJournal(source,key);
  j.store(f.p);j.storeWriteApproval({...f.review,kind:"owner-client-write-v1",workspaceId:"mobility-owner"});
  const intent={requestId:id,fingerprint:f.p.fingerprint,workspaceId:"mobility-owner",reviewerId:owner,gridBefore:f.v.gridBefore,gridAfter:f.v.gridAfter,at};
  j.reserveWriteIntent(intent);
  // Simulate process loss after durable intent but before the outcome is recorded.
  // Source is quiescent; never use a rolling copy of a live journal.
  for(const name of await readdir(source)){
   assert.ok(name.startsWith(id+"."));
   await copyFile(join(source,name),join(restored,name));
   await chmod(join(restored,name),0o600);
   assert.deepEqual(await readFile(join(restored,name)),await readFile(join(source,name)));
  }
  assert.equal((await readdir(restored)).length,3);
  assert.throws(()=>new ClientOperationJournal(restored,wrong).read(id));
  const recovered=new ClientOperationJournal(restored,key);
  assert.deepEqual(recovered.auditQuiescent(),{records:3,plans:1,intents:1,unresolved:1,reviewRequired:1,expectedObserved:0});
  assert.throws(()=>new ClientOperationJournal(restored,wrong).auditQuiescent(),/JOURNAL_RECOVERY_AUDIT_FAILED/);
  assert.deepEqual(recovered.read(id),f.p);
  assert.equal(recovered.readWriteApproval(id).fingerprint,f.p.fingerprint);
  assert.throws(()=>recovered.readWriteOutcome(id));
  assert.throws(()=>recovered.reserveWriteIntent(intent),/JOURNAL_ALREADY_RECORDED/);
  let sends=0;
  await assert.rejects(executeReviewedClientWrite(id,{
   journal:recovered,now:()=>ms,
   currentOwner:async()=>({subject:owner,workspaceId:"mobility-owner",role:"owner",expiresAt:ms+120000}),
   withExclusiveWriter:async fn=>fn(),
   readGrid:async()=>f.initial,
   sendOnce:async()=>{sends++;}
  }));
  assert.equal(sends,0);
  recovered.recordWriteOutcome({requestId:id,fingerprint:f.p.fingerprint,transport:"uncertain",observation:"expected-state-observed",at});
  assert.deepEqual(recovered.auditQuiescent(),{records:4,plans:1,intents:1,unresolved:0,reviewRequired:1,expectedObserved:1});
  const file=join(restored,id+".write-approval"),original=await readFile(file);
  await unlink(file);
  assert.throws(()=>recovered.auditQuiescent(),/JOURNAL_RECOVERY_AUDIT_FAILED/);
  await writeFile(file,original,{mode:0o600});
  const damaged=Buffer.from(original);damaged[28]^=1;
  await writeFile(file,damaged);
  assert.throws(()=>recovered.auditQuiescent(),/JOURNAL_RECOVERY_AUDIT_FAILED/);
 }finally{key.fill(0);wrong.fill(0);await rm(root,{recursive:true,force:true});}
});
