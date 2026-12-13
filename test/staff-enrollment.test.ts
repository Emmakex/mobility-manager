import test from "node:test";
import assert from "node:assert/strict";
import {StaffEnrollmentController,type EnrollmentPorts} from "../src/auth/staff-enrollment.ts";
import {staffEnrollmentForm,staffEnrollmentPage} from "../src/ui/private-workspace.ts";
import {selectRoute} from "../src/runtime/connection-routing.ts";
import type {WebPrincipal} from "../src/auth/web-access.ts";
const owner="11111111-1111-4111-8111-111111111111",staff="22222222-2222-4222-8222-222222222222",now=Date.now(),session="a".repeat(43);
const principal:WebPrincipal={subject:owner,workspaceId:"mobility-owner",role:"owner",expiresAt:now+120000};
test("owner enrollment reviews exact staff role, generates temporary secret once, and orders disabled account before membership and enable",async()=>{
 const events:string[]=[];let pass="";
 const ports:EnrollmentPorts={now:()=>now,exclusive:async fn=>fn(),audit:async e=>{assert.equal("password" in e,false);events.push(e.stage);},createDisabled:async(input,password)=>{assert.equal(input.email,"staff@example.invalid");pass=password;return staff;},addMembership:async m=>{assert.deepEqual(m,{subject:staff,role:"commercial",enabled:true});},enableNew:async id=>{assert.equal(id,staff);}};
 const c=new StaffEnrollmentController(owner,ports);
 const csrf=c.begin(principal,session);assert.match(staffEnrollmentForm(csrf),/Crear cuenta/);
 const form=new URLSearchParams({action:"create",csrf,firstName:"<Nombre>",lastName:"Prueba",email:"STAFF@example.invalid",role:"commercial"}).toString();
 await assert.rejects(c.submit(form,"b".repeat(43),async()=>principal));
 await assert.rejects(c.submit(form,session,async()=>({...principal,role:"admin"})));
 const review=await c.submit(form,session,async()=>principal);assert.equal(review.kind,"review");if(review.kind!=="review")throw Error();
 assert.equal(events.length,0);assert.match(staffEnrollmentPage(review),/&lt;Nombre&gt;/);
 const confirm=new URLSearchParams({action:"confirm",csrf:review.csrf}).toString();
 const result=await c.submit(confirm,session,async()=>principal);assert.equal(result.kind,"created");if(result.kind!=="created")throw Error();
 assert.equal(result.password,pass);assert.match(pass,/^[A-Za-z0-9_-]{32}!Aa7$/);assert.deepEqual(events,["intent","disabled-created","membership-added","enabled"]);
 await assert.rejects(c.submit(confirm,session,async()=>principal));
});
test("owner role cannot be requested and failed membership never enables the new account",async()=>{
 let enables=0;const c=new StaffEnrollmentController(owner,{now:()=>now,exclusive:async fn=>fn(),audit:async()=>{},createDisabled:async()=>staff,addMembership:async()=>{throw Error("fixture");},enableNew:async()=>{enables++;}});
 const csrf=c.begin(principal,session);
 const form={action:"create",csrf,firstName:"Nombre",lastName:"Prueba",email:"staff@example.invalid",role:"owner"};
 await assert.rejects(c.submit(new URLSearchParams(form).toString(),session,async()=>principal));
 const review=await c.submit(new URLSearchParams({...form,role:"reader"}).toString(),session,async()=>principal);if(review.kind!=="review")throw Error();
 const result=await c.submit(new URLSearchParams({action:"confirm",csrf:review.csrf}).toString(),session,async()=>principal);
 assert.equal(result.kind,"review-required");assert.equal(enables,0);
});
test("user enrollment route is explicitly opt-in and does not expose provider admin",()=>{
 const cb="https://chatgpt.com/connector_platform_oauth_redirect";
 assert.equal(selectRoute("POST","/app/users",cb,true,false),null);
 assert.equal(selectRoute("POST","/app/users",cb,true,false,true)?.target,"web");
 assert.equal(selectRoute("POST","/app/users?x=1",cb,true,false,true),null);
 assert.equal(selectRoute("POST","/admin/realms/mobility-connection/users",cb,true,false,true),null);
});
