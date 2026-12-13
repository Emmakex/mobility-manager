import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,mkdir,chmod} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {staffIdentityAdapter} from "../src/auth/staff-identity-adapter.ts";
import {staffEnrollmentStore,readStaffMemberships} from "../src/auth/staff-enrollment-store.ts";
import {WebAccessPolicy,WEB_CLIENT,WEB_ISSUER} from "../src/auth/web-access.ts";
const owner="11111111-1111-4111-8111-111111111111",staff="22222222-2222-4222-8222-222222222222",group="33333333-3333-4333-8333-333333333333",req="44444444-4444-4444-8444-444444444444";
const input={firstName:"Fixture",lastName:"Employee",email:"staff@example.invalid",role:"commercial" as const};
test("staff adapter creates disabled user in exact group, verifies then enables only fresh subject",async()=>{
 let enabled=false,created=0,updates=0;
 const a=staffIdentityAdapter({ownerSubject:owner,groupId:group,token:async()=>"fixture-token-value-123456",loadCa:async()=>"fixture-ca"},async c=>{
  assert.equal(c.path.includes("/users?"),false);
  if(c.method==="POST"){created++;const b=c.body as Record<string,unknown>;assert.equal(b.enabled,false);assert.deepEqual(b.groups,["/mobility-web-staff"]);assert.deepEqual(b.requiredActions,["CONFIGURE_TOTP","UPDATE_PASSWORD"]);assert.equal("realmRoles" in b,false);return {status:201,location:"/admin/realms/mobility-connection/users/"+staff};}
  if(c.path.endsWith("/groups/count"))return {status:200,body:{count:1}};
  if(c.path.endsWith("/groups"))return {status:200,body:[{id:group,path:"/mobility-web-staff"}]};
  assert.ok(c.path.endsWith(staff));
  if(c.method==="PUT"){updates++;assert.deepEqual(c.body,{enabled:true});enabled=true;return {status:204};}
  return {status:200,body:{id:staff,username:input.email,email:input.email,firstName:input.firstName,lastName:input.lastName,enabled,emailVerified:false,requiredActions:["UPDATE_PASSWORD","CONFIGURE_TOTP"]}};
 });
 await assert.rejects(a.enableNew(owner,input));await assert.rejects(a.enableNew(staff,input));
 assert.equal(await a.createDisabled(input,"a".repeat(32)+"!Aa7"),staff);
 assert.equal(enabled,false);await a.enableNew(staff,input);assert.equal(enabled,true);
 await assert.rejects(a.enableNew(staff,input));assert.equal(created,1);assert.equal(updates,1);
});
test("immutable staff membership persists across store reopen and cannot override owner",async()=>{
 const root=await mkdtemp(join(tmpdir(),"mobility-staff-store-")),members=join(root,"members"),audit=join(root,"audit");
 try{
  await mkdir(members, {mode:0o750});await chmod(members,0o750);await mkdir(audit,{mode:0o700});
  const custody={uid:process.getuid!(),gid:process.getgid!()};
  const store=staffEnrollmentStore({members,audit,custody,owner});
  const policy=new WebAccessPolicy({workspaceId:"mobility-owner",ownerSubject:owner,members:[{subject:owner,role:"owner",enabled:true}]},()=>readStaffMemberships(members,custody,owner));
  const now=Date.now(),claims=(sub:string)=>({active:true,iss:WEB_ISSUER,client_id:WEB_CLIENT,aud:WEB_CLIENT,sub,scope:"openid",exp:Math.floor(now/1000)+120});
  assert.equal(policy.authorize(claims(staff),now),null);
  await store.exclusive(async()=>{
   await store.audit({requestId:req,actor:owner,role:"commercial",emailSha256:"a".repeat(64),stage:"intent"});
   await store.addMembership({subject:staff,role:"commercial",enabled:true});
   await assert.rejects(store.addMembership({subject:owner,role:"reader",enabled:true}));
   await assert.rejects(store.addMembership({subject:staff,role:"admin",enabled:true}));
  });
  const principal=policy.authorize(claims(staff),now)!;assert.equal(principal.role,"commercial");assert.equal(policy.permits(principal,"users",now),false);
  assert.deepEqual(readStaffMemberships(members,custody,owner),[{subject:staff,role:"commercial",enabled:true}]);
  await chmod(members,0o777);assert.equal(policy.authorize(claims(staff),now),null);assert.equal(policy.authorize(claims(owner),now)?.role,"owner");
 }finally{await rm(root,{recursive:true,force:true});}
});

test("staff adapter refuses duplicate creation without listing or retrying",async()=>{
 let calls=0;
 const a=staffIdentityAdapter({ownerSubject:owner,groupId:group,token:async()=>"fixture-token-value-123456",loadCa:async()=>"fixture-ca"},async c=>{
  calls++;assert.equal(c.method,"POST");assert.equal(c.path,"/admin/realms/mobility-connection/users");return {status:409};
 });
 await assert.rejects(a.createDisabled(input,"a".repeat(32)+"!Aa7"),/STAFF_DUPLICATE/);
 await assert.rejects(a.enableNew(staff,input));assert.equal(calls,1);
});
test("staff adapter rejects hidden additional group membership",async()=>{
 let updates=0;
 const a=staffIdentityAdapter({ownerSubject:owner,groupId:group,token:async()=>"fixture-token-value-123456",loadCa:async()=>"fixture-ca"},async c=>{
  if(c.method==="POST")return {status:201,location:"/admin/realms/mobility-connection/users/"+staff};
  if(c.method==="PUT"){updates++;return {status:204};}
  if(c.path.endsWith("/groups/count"))return {status:200,body:{count:2}};
  if(c.path.endsWith("/groups"))return {status:200,body:[{id:group,path:"/mobility-web-staff"}]};
  return {status:200,body:{id:staff,username:input.email,email:input.email,firstName:input.firstName,lastName:input.lastName,enabled:false,emailVerified:false,requiredActions:["UPDATE_PASSWORD","CONFIGURE_TOTP"]}};
 });
 await assert.rejects(a.createDisabled(input,"a".repeat(32)+"!Aa7"));
 await assert.rejects(a.enableNew(staff,input));assert.equal(updates,0);
});

test("staff audit blocks a new mutation after interrupted enrollment and restart",async()=>{
 const root=await mkdtemp(join(tmpdir(),"mobility-staff-audit-")),members=join(root,"members"),audit=join(root,"audit");
 try{
  await mkdir(members,{mode:0o750});await chmod(members,0o750);await mkdir(audit,{mode:0o700});
  const o={members,audit,custody:{uid:process.getuid!(),gid:process.getgid!()},owner};
  const store=staffEnrollmentStore(o);
  await store.exclusive(async()=>{await store.audit({requestId:req,actor:owner,role:"reader",emailSha256:"a".repeat(64),stage:"intent"});});
  let invoked=false;
  await assert.rejects(staffEnrollmentStore(o).exclusive(async()=>{invoked=true;}),/STAFF_AUDIT_REVIEW_REQUIRED/);
  assert.equal(invoked,false);
 }finally{await rm(root,{recursive:true,force:true});}
});
test("complete audit and exact membership permit the next exclusive operation after restart",async()=>{
 const root=await mkdtemp(join(tmpdir(),"mobility-staff-audit-")),members=join(root,"members"),audit=join(root,"audit");
 try{
  await mkdir(members,{mode:0o750});await chmod(members,0o750);await mkdir(audit,{mode:0o700});
  const o={members,audit,custody:{uid:process.getuid!(),gid:process.getgid!()},owner};
  const store=staffEnrollmentStore(o);
  const event={requestId:req,actor:owner,role:"reader" as const,emailSha256:"a".repeat(64)};
  await store.exclusive(async()=>{
   await store.audit({...event,stage:"intent"});
   await store.audit({...event,subject:staff,stage:"disabled-created"});
   await store.addMembership({subject:staff,role:"reader",enabled:true});
   await store.audit({...event,subject:staff,stage:"membership-added"});
   await store.audit({...event,subject:staff,stage:"enabled"});
  });
  assert.equal(await staffEnrollmentStore(o).exclusive(async()=>true),true);
 }finally{await rm(root,{recursive:true,force:true});}
});
