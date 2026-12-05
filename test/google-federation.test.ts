import assert from "node:assert/strict";
import {test} from "node:test";
import {federatedSheetsToken} from "../src/auth/google-federation.ts";
import {SHEETS_SCOPE} from "../src/auth/google-service-account.ts";
import {CrmReadError} from "../src/crm/reader.ts";
import {privateSheetsReader} from "../src/crm/private-config.ts";
const audience="//iam.googleapis.com/projects/123456789012/locations/global/workloadIdentityPools/mobility-test/providers/oidc-test";
const serviceAccount="mobility-crm-reader@fixture-project.iam.gserviceaccount.com";
const subject="synthetic.header.signature";
const stsToken="synthetic_federated_token_000";
const finalToken="synthetic_sheets_token_000000";
const err=(code:string)=>(e:unknown)=>e instanceof CrmReadError&&e.code===code&&!JSON.stringify(e).includes(finalToken)&&!JSON.stringify(e).includes(subject);
function lab(opts:{badSubject?:boolean;stsStatus?:number;iamStatus?:number;badExpiry?:boolean;badSts?:boolean;badJson?:boolean}={}){
 let time=1700000000000,stsCalls=0,iamCalls=0,subjectCalls=0;
 const provider=federatedSheetsToken({audience,serviceAccount,now:()=>time,subject:async()=>{subjectCalls++;return opts.badSubject?"not a jwt":subject;},fetcher:async(input,init)=>{
   assert.equal(init?.method,"POST");assert.equal(init?.redirect,"error");
   const body=JSON.parse(String(init?.body));
   if(input==="https://sts.googleapis.com/v1/token"){
     stsCalls++;assert.equal(new Headers(init?.headers).get("authorization"),null);
     assert.deepEqual(body,{grantType:"urn:ietf:params:oauth:grant-type:token-exchange",audience,scope:"https://www.googleapis.com/auth/cloud-platform",requestedTokenType:"urn:ietf:params:oauth:token-type:access_token",subjectTokenType:"urn:ietf:params:oauth:token-type:jwt",subjectToken:subject});
     return Response.json({access_token:stsToken,issued_token_type:opts.badSts?"unexpected":"urn:ietf:params:oauth:token-type:access_token",token_type:"Bearer",expires_in:3600},{status:opts.stsStatus??200});
   }
   iamCalls++;assert.equal(input,"https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/"+encodeURIComponent(serviceAccount)+":generateAccessToken");
   assert.equal(new Headers(init?.headers).get("authorization"),"Bearer "+stsToken);
   assert.deepEqual(body,{scope:[SHEETS_SCOPE],lifetime:"600s"});
   if(opts.badJson)return new Response(subject+" raw body");
   return Response.json({accessToken:finalToken,expireTime:new Date(time+(opts.badExpiry?7200000:600000)).toISOString()},{status:opts.iamStatus??200});
 }});
 return {provider,calls:()=>[stsCalls,iamCalls,subjectCalls],advance:(ms:number)=>{time+=ms;}};
}
test("federation exchanges exact audience and only readonly final scope",async()=>{const l=lab();assert.equal(await l.provider(),finalToken);assert.deepEqual(l.calls(),[1,1,1]);});
test("cached final token renews and reloads workload assertion",async()=>{const l=lab();await l.provider();await l.provider();assert.deepEqual(l.calls(),[1,1,1]);l.advance(540000);await l.provider();assert.deepEqual(l.calls(),[2,2,2]);});
test("concurrent federation calls coalesce",async()=>{const l=lab();assert.deepEqual(await Promise.all([l.provider(),l.provider(),l.provider()]),[finalToken,finalToken,finalToken]);assert.deepEqual(l.calls(),[1,1,1]);});
test("malformed external assertion fails before STS",async()=>{const l=lab({badSubject:true});await assert.rejects(l.provider,err("INVALID_FEDERATION_SUBJECT"));assert.deepEqual(l.calls(),[0,0,1]);});
test("STS denial does not reach IAM and is not cached",async()=>{const l=lab({stsStatus:403});await assert.rejects(l.provider,err("STS_DENIED"));await assert.rejects(l.provider,err("STS_DENIED"));assert.deepEqual(l.calls(),[2,0,2]);});
test("invalid STS token type fails closed",async()=>{const l=lab({badSts:true});await assert.rejects(l.provider,err("STS_INVALID_RESPONSE"));assert.deepEqual(l.calls(),[1,0,1]);});
test("IAM denial and expiry are rejected",async()=>{await assert.rejects(lab({iamStatus:403}).provider,err("IAM_DENIED"));await assert.rejects(lab({badExpiry:true}).provider,err("IAM_INVALID_EXPIRY"));});
test("malformed IAM response is redacted",async()=>{await assert.rejects(lab({badJson:true}).provider,err("IAM_INVALID_RESPONSE"));});
test("refresh failure cannot return expired cache",async()=>{
 let time=1700000000000,calls=0;
 const p=federatedSheetsToken({audience,serviceAccount,now:()=>time,subject:async()=>subject,fetcher:async(input)=>{
   if(input==="https://sts.googleapis.com/v1/token")return ++calls===1?Response.json({access_token:stsToken,issued_token_type:"urn:ietf:params:oauth:token-type:access_token",token_type:"Bearer",expires_in:3600}):new Response("private",{status:503});
   return Response.json({accessToken:finalToken,expireTime:new Date(time+600000).toISOString()});
 }});
 assert.equal(await p(),finalToken);time+=600001;await assert.rejects(p,err("STS_UNAVAILABLE"));
});
test("arbitrary provider URL and account are rejected",()=>{for(const cfg of [{audience:"https://example.invalid",serviceAccount},{audience,serviceAccount:"other@fixture-project.iam.gserviceaccount.com"}])assert.throws(()=>federatedSheetsToken({...cfg,subject:async()=>subject}),err("INVALID_FEDERATION_CONFIGURATION"));});
test("federation config cannot silently fall back to another mode",()=>{const env={MOBILITY_CRM_WORKBOOK_ID:"synthetic_fixture_workbook_00000000",MOBILITY_CRM_FEDERATION_SUBJECT_FILE:"/tmp/subject",MOBILITY_CRM_FEDERATION_AUDIENCE:audience,MOBILITY_CRM_FEDERATION_SERVICE_ACCOUNT:serviceAccount};assert.ok(privateSheetsReader(env));assert.throws(()=>privateSheetsReader({...env,MOBILITY_CRM_TOKEN_FILE:"/tmp/token"}),err("INVALID_CONFIGURATION"));assert.throws(()=>privateSheetsReader({...env,MOBILITY_CRM_FEDERATION_AUDIENCE:undefined}),err("INVALID_CONFIGURATION"));});
