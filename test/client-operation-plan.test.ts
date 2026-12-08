import test from "node:test";
import assert from "node:assert/strict";
import {previewClientOperation,compareClientOperation} from "../src/crm/client-operation-plan.ts";
import {prepareClientOperation} from "../src/crm/client-operation-prepare.ts";
const createdAt="2026-01-01T10:00:00.000Z";
const context={actorId:"fixture-owner",workspaceId:"fixture",requestId:"12345678-1234-4234-8234-123456789abc",createdAt,expiresAt:"2026-01-01T10:15:00.000Z"};
const client={id:"CLI-1",name:"Empresa ficticia A",line:"Transportes",state:"Activo"};
const snapshot={source:"google-sheets",asOf:createdAt,rows:[client]};
const create={operation:"create",clientId:"CLI-2",name:"Empresa ficticia B",line:"Ambas"};
const rename={operation:"rename",clientId:"CLI-1",name:"Empresa ficticia C"};
test("creation preview contains only minimal established client fields and cannot execute",()=>{
 const plan=previewClientOperation(context,snapshot,create);
 assert.deepEqual(plan.changes,[{field:"ID cliente",before:null,after:"CLI-2"},{field:"Nombre o empresa",before:null,after:"Empresa ficticia B"},{field:"Línea",before:null,after:"Ambas"},{field:"Estado",before:null,after:"Identificado"}]);
 assert.equal(plan.executable,false);assert.equal(plan.requiresReview,true);
 assert.match(plan.fingerprint,/^[a-f0-9]{64}$/);assert.equal(snapshot.rows.length,1);
});
test("rename only changes name, no contacts, state or line",()=>{
 const plan=previewClientOperation(context,snapshot,rename);
 assert.deepEqual(plan.changes,[{field:"Nombre o empresa",before:"Empresa ficticia A",after:"Empresa ficticia C"}]);
 assert.equal(plan.executable,false);assert.equal(snapshot.rows[0].name,"Empresa ficticia A");
});
test("rejects duplicate IDs, duplicate names, absent rename targets, no-op and full capacity",()=>{
 for(const op of [{...create,clientId:"CLI-1"},{...create,name:"EMPRESA FICTICIA A"},{...rename,clientId:"CLI-2"},{...rename,name:client.name}])assert.throws(()=>previewClientOperation(context,snapshot,op));
 assert.throws(()=>previewClientOperation(context,{...snapshot,rows:[client,client]},create));
 const full=Array.from({length:300},(_,i)=>({...client,id:"CLIENT-"+i,name:"Fixture "+i}));
 assert.throws(()=>previewClientOperation(context,{...snapshot,rows:full},create),/CAPACITY/);
});
test("rejects forbidden fields, synthetic source, unsafe literal values and contact columns",()=>{
 for(const op of [{...create,email:"fixture@example.invalid"},{...rename,line:"Ambas"},{...create,name:"=1+1"},{...create,name:"@SUM(A1)"},{...create,name:"line\nbreak"},{...create,name:" "},{...create,name:"a".repeat(161)}])assert.throws(()=>previewClientOperation(context,snapshot,op));
 assert.throws(()=>previewClientOperation(context,{...snapshot,source:"synthetic-fixtures"},create));
 assert.throws(()=>previewClientOperation(context,{...snapshot,rows:[{...client,email:"fixture@example.invalid"}]},create));
});
test("fingerprint binds owner, workspace, request, exact operation and baseline, not row ordering or refreshed timestamp",()=>{
 const second={...client,id:"CLI-3",name:"Empresa ficticia D"};
 const base={...snapshot,rows:[client,second]};
 const plan=previewClientOperation(context,base,create);
 const fresh={...base,asOf:"2026-01-01T10:05:00.000Z",rows:[second,client]};
 const check=(c:unknown,s:unknown,o:unknown)=>compareClientOperation(c,s,o,plan.fingerprint,"2026-01-01T10:05:00.000Z").matches;
 assert.equal(check(context,fresh,create),true);
 assert.equal(check({...context,actorId:"different"},fresh,create),false);
 assert.equal(check({...context,workspaceId:"different"},fresh,create),false);
 assert.equal(check(context,fresh,{...create,name:"Empresa ficticia E"}),false);
 assert.equal(check(context,{...fresh,rows:[second,{...client,state:"Inactivo"}]},create),false);
});
test("rejects stale and future snapshots and expired review windows",()=>{
 assert.throws(()=>previewClientOperation(context,{...snapshot,asOf:"2026-01-01T09:58:00.000Z"},create),/INVALID_REVIEW_WINDOW/);
 const plan=previewClientOperation(context,snapshot,create);
 assert.throws(()=>compareClientOperation(context,{...snapshot,asOf:"2026-01-01T10:15:00.000Z"},create,plan.fingerprint,"2026-01-01T10:15:00.000Z"),/INVALID_REVIEW_WINDOW/);
 assert.throws(()=>previewClientOperation(context,{...snapshot,asOf:"2026-01-01T10:01:00.000Z"},create),/INVALID_REVIEW_WINDOW/);
});
test("internal preparation generates server-side IDs and expiry, accepts one bounded snapshot, rejects caller identities",async()=>{
 let reads=0;
 const read=async()=>{reads++;return {...snapshot,asOf:new Date().toISOString()};};
 const identity={actorId:"fixture-owner",workspaceId:"fixture"};
 const plan=await prepareClientOperation({operation:"create",name:create.name,line:create.line},identity,read);
 assert.match(plan.clientId,/^CLI-[a-f0-9-]{36}$/);
 assert.equal(plan.context.actorId,identity.actorId);assert.equal(plan.context.workspaceId,identity.workspaceId);
 assert.equal(Date.parse(plan.context.expiresAt)-Date.parse(plan.context.createdAt),900000);
 assert.equal(plan.executable,false);assert.equal(reads,1);
 await assert.rejects(prepareClientOperation({operation:"create",clientId:"CLI-2",name:create.name,line:create.line},identity,read));
 await assert.rejects(prepareClientOperation({operation:"rename",clientId:"CLI-1",name:"Fixture",actorId:"other"},identity,read));
 assert.equal(reads,1);
});
