import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,realpathSync,rmSync,readFileSync,writeFileSync,statSync,chmodSync,symlinkSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {randomBytes} from "node:crypto";
import {previewClientOperation} from "../src/crm/client-operation-plan.ts";
import {ClientOperationJournal} from "../src/crm/client-operation-journal.ts";
const createdAt="2026-01-01T10:00:00.000Z",at="2026-01-01T10:05:00.000Z";
const context={actorId:"fixture-owner",workspaceId:"fixture",requestId:"12345678-1234-4234-8234-123456789abc",createdAt,expiresAt:"2026-01-01T10:15:00.000Z"};
const client={id:"CLI-1",name:"Fixture existing",line:"Transportes",state:"Activo"};
const snapshot={source:"google-sheets",asOf:createdAt,rows:[client]};
const fresh={...snapshot,asOf:at};
const plan=previewClientOperation(context,snapshot,{operation:"create",clientId:"CLI-2",name:"Fixture candidate",line:"Ambas"});
const auth={workspaceId:"fixture",ownerId:"fixture-owner"};
const observation={requestId:context.requestId,fingerprint:plan.fingerprint,decision:"approve-in-lab" as const};
function fixture(fn:(j:ClientOperationJournal,root:string,key:Buffer)=>void){
 const root=realpathSync(mkdtempSync(join(tmpdir(),"mobility-journal-"))),key=randomBytes(32);
 try{fn(new ClientOperationJournal(root,key),root,key);}finally{rmSync(root,{recursive:true,force:true});}
}
test("encrypted plan survives reopen, has no plaintext customer name and cannot be overwritten",()=>fixture((j,root,key)=>{
 j.store(plan);
 const file=join(root,context.requestId+".plan");
 assert.equal(statSync(file).mode&0o777,0o600);
 assert.equal(readFileSync(file).includes(Buffer.from("Fixture candidate")),false);
 assert.deepEqual(new ClientOperationJournal(root,key).read(context.requestId),plan);
 assert.throws(()=>j.store(plan),/JOURNAL_ALREADY_RECORDED/);
 assert.throws(()=>new ClientOperationJournal(root,randomBytes(32)).read(context.requestId));
}));
test("review and single-use lab claim persist across processes/instances; never executable",()=>fixture((j,root,key)=>{
 j.store(plan);
 assert.throws(()=>j.claimInLab(context.requestId,auth,fresh,at));
 const review=j.observeInLab(observation,auth,fresh,at);assert.equal(review.executable,false);
 const reopened=new ClientOperationJournal(root,key);
 const claim=reopened.claimInLab(context.requestId,auth,fresh,at);assert.equal(claim.executable,false);
 assert.throws(()=>j.claimInLab(context.requestId,auth,fresh,at),/JOURNAL_ALREADY_RECORDED/);
 assert.throws(()=>j.observeInLab(observation,auth,fresh,at),/JOURNAL_ALREADY_RECORDED/);
}));
test("reject cannot be overwritten by approval or claimed",()=>fixture(j=>{
 j.store(plan);j.observeInLab({...observation,decision:"reject"},auth,fresh,at);
 assert.throws(()=>j.observeInLab(observation,auth,fresh,at),/JOURNAL_ALREADY_RECORDED/);
 assert.throws(()=>j.claimInLab(context.requestId,auth,fresh,at),/REVIEW_NOT_ACCEPTED/);
}));
test("wrong identity, wrong fingerprint, stale snapshot or expiry fails closed",()=>fixture(j=>{
 j.store(plan);
 assert.throws(()=>j.observeInLab(observation,{...auth,ownerId:"other"},fresh,at),/REVIEW_CONTEXT_MISMATCH/);
 assert.throws(()=>j.observeInLab({...observation,fingerprint:"a".repeat(64)},auth,fresh,at),/REVIEW_FINGERPRINT_MISMATCH/);
 const changed={...fresh,rows:[{...client,state:"Inactivo"}]};
 assert.throws(()=>j.observeInLab(observation,auth,changed,at),/STALE_PLAN/);
 j.observeInLab(observation,auth,fresh,at);
 assert.throws(()=>j.claimInLab(context.requestId,auth,changed,at),/STALE_PLAN/);
 assert.throws(()=>j.claimInLab(context.requestId,auth,{...fresh,asOf:context.expiresAt},context.expiresAt),/REVIEW_EXPIRED/);
}));
test("ciphertext alteration or substitution of a different event is rejected",()=>fixture((j,root)=>{
 j.store(plan);j.observeInLab(observation,auth,fresh,at);
 const f=join(root,context.requestId+".plan"),raw=readFileSync(f);
 raw[raw.length-1]^=1;writeFileSync(f,raw);assert.throws(()=>j.read(context.requestId));
 writeFileSync(f,readFileSync(join(root,context.requestId+".review")));assert.throws(()=>j.read(context.requestId));
}));
test("unsafe directory and plan files, symlinks, forged plans and traversal fail closed",()=>fixture((j,root,key)=>{
 assert.throws(()=>j.read("../outside"));
 assert.throws(()=>j.store({...plan,fingerprint:"a".repeat(64)}),/PLAN_INTEGRITY/);
 j.store(plan);const f=join(root,context.requestId+".plan");
 chmodSync(f,0o644);assert.throws(()=>j.read(context.requestId),/JOURNAL_CUSTODY/);chmodSync(f,0o600);
 const other="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
 symlinkSync(f,join(root,other+".plan"));assert.throws(()=>j.read(other));
 chmodSync(root,0o755);assert.throws(()=>new ClientOperationJournal(root,key),/PRIVATE_JOURNAL_REQUIRED/);chmodSync(root,0o700);
}));
