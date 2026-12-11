// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import {test} from "node:test";
import assert from "node:assert/strict";
import {isolatedWriterToken,writerServiceAccountProbe,isSafeWriterIamFailure,isSafeWriterStsFailure} from "../src/auth/google-writer-federation.ts";
const audience="//iam.googleapis.com/projects/123456789/locations/global/workloadIdentityPools/mobility-writer/providers/private-oidc";
const account="mobility-crm-writer@synthetic-project.iam.gserviceaccount.com";
const now=Date.parse("2026-12-09T12:00:00Z");
const base={audience,serviceAccount:account,subject:async()=>"synthetic.jwt.assertion",now:()=>now};
const intermediate="synthetic-federated-token";
const final="synthetic-writer-token";
const sts=()=>new Response(JSON.stringify({access_token:intermediate,issued_token_type:"urn:ietf:params:oauth:token-type:access_token",token_type:"Bearer",expires_in:600}));
const iam=(expiry=now+600000)=>new Response(JSON.stringify({accessToken:final,expireTime:new Date(expiry).toISOString()}));
test("writer identity rejects reader account and reader or foreign pool before network",()=>{
 assert.throws(()=>isolatedWriterToken({...base,serviceAccount:account.replace("writer","reader")}),/WRITER_CONFIG_INVALID/);
 assert.throws(()=>isolatedWriterToken({...base,audience:audience.replace("mobility-writer","mobility-ovh")}),/WRITER_CONFIG_INVALID/);
 assert.throws(()=>isolatedWriterToken({...base,audience:audience.replace("private-oidc","other")}),/WRITER_CONFIG_INVALID/);
});
test("writer obtains one bounded token for fixed endpoints and scope",async()=>{
 const calls:{url:string;init:RequestInit|undefined}[]=[];
 const token=isolatedWriterToken({...base,fetcher:async(input,init)=>{
  calls.push({url:String(input),init});return calls.length===1?sts():iam();
 }});
 assert.equal(await token(),final);
 assert.equal(calls.length,2);
 assert.equal(calls[0].url,"https://sts.googleapis.com/v1/token");
 assert.equal(calls[1].url,"https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/"+encodeURIComponent(account)+":generateAccessToken");
 assert.equal(JSON.parse(String(calls[0].init?.body)).audience,audience);
 assert.deepEqual(JSON.parse(String(calls[1].init?.body)),{scope:["https://www.googleapis.com/auth/spreadsheets"],lifetime:"600s"});
 assert.equal(new Headers(calls[1].init?.headers).get("authorization"),"Bearer "+intermediate);
 assert.ok(calls.every(c=>c.init?.method==="POST"&&c.init.redirect==="error"&&c.init.cache==="no-store"));
 await assert.rejects(token(),/WRITER_TOKEN_ALREADY_ATTEMPTED/);
 assert.equal(calls.length,2);
});
test("writer denial is redacted and does not retry",async()=>{
 let calls=0;
 const token=isolatedWriterToken({...base,fetcher:async()=>{calls++;return new Response("synthetic private body",{status:403});}});
 await assert.rejects(token(),/^Error: WRITER_STS_FAILED:STS_HTTP_403_OTHER$/);
 await assert.rejects(token(),/WRITER_TOKEN_ALREADY_ATTEMPTED/);
 assert.equal(calls,1);
});
test("writer refuses invalid lifetime and concurrent second token acquisition",async()=>{
 let calls=0;
 const token=isolatedWriterToken({...base,fetcher:async()=>++calls===1?sts():iam(now+3600000)});
 const first=token();
 await assert.rejects(token(),/WRITER_TOKEN_ALREADY_ATTEMPTED/);
 await assert.rejects(first,/WRITER_IAM_FAILED/);
 assert.equal(calls,2);
});
test("malformed writer assertion stops before the network",async()=>{
 let calls=0;
 const token=isolatedWriterToken({...base,subject:async()=>"invalid",fetcher:async()=>{calls++;return sts();}});
 await assert.rejects(token(),/WRITER_SUBJECT_INVALID/);
 assert.equal(calls,0);
});

test("service account probe requests only email scope and returns metadata once",async()=>{
 const serviceAccount="mobility-crm-writer@kairoseth-mobility-manager.iam.gserviceaccount.com";
 const calls:{url:string;init:RequestInit|undefined}[]=[];
 const probe=writerServiceAccountProbe({...base,serviceAccount,fetcher:async(input,init)=>{
  calls.push({url:String(input),init});return calls.length===1?sts():iam(now+300000);
 }});
 assert.deepEqual(await probe(),{expiresInSeconds:300});
 assert.equal(calls.length,2);
 assert.equal(calls[1].url,"https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/"+encodeURIComponent(serviceAccount)+":generateAccessToken");
 assert.deepEqual(JSON.parse(String(calls[1].init?.body)),{scope:["https://www.googleapis.com/auth/userinfo.email"],lifetime:"300s"});
 await assert.rejects(probe(),/WRITER_TOKEN_ALREADY_ATTEMPTED/);
 assert.equal(calls.length,2);
 assert.throws(()=>writerServiceAccountProbe(base),/WRITER_PROBE_ACCOUNT_INVALID/);
});
test("service account probe refuses token lifetime beyond pilot limit",async()=>{
 let calls=0;
 const probe=writerServiceAccountProbe({...base,serviceAccount:"mobility-crm-writer@kairoseth-mobility-manager.iam.gserviceaccount.com",fetcher:async()=>++calls===1?sts():iam(now+600000)});
 await assert.rejects(probe(),/WRITER_IAM_FAILED/);
 assert.equal(calls,2);
});

test("pinned account transport rejects unapproved endpoint and IAM before STS",async()=>{
 const {pinnedWriterProbeFetch}=await import("../src/auth/pinned-sts-transport.ts");
 const fetcher=pinnedWriterProbeFetch("192.0.2.1","192.0.2.2");
 const iamUrl="https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/"+encodeURIComponent("mobility-crm-writer@kairoseth-mobility-manager.iam.gserviceaccount.com")+":generateAccessToken";
 await assert.rejects(fetcher(iamUrl,{method:"POST"}),/WRITER_PROBE_REQUEST_ORDER_INVALID/);
 await assert.rejects(fetcher("https://sheets.googleapis.com/v4/spreadsheets/fixture",{method:"POST"}),/WRITER_PROBE_REQUEST_ORDER_INVALID/);
 // STS guard rejects before opening sockets; the attempted stage cannot be repeated.
 await assert.rejects(fetcher("https://sts.googleapis.com/v1/token",{method:"POST",redirect:"error",body:"{}",headers:{Authorization:"Bearer fixture"}}),/STS_REQUEST_INVALID/);
 await assert.rejects(fetcher("https://sts.googleapis.com/v1/token",{method:"POST"}),/WRITER_PROBE_REQUEST_ORDER_INVALID/);
 await assert.rejects(fetcher(iamUrl,{method:"POST",redirect:"error",headers:{Authorization:"Bearer synthetic-federated-token"},body:JSON.stringify({scope:["https://www.googleapis.com/auth/spreadsheets"],lifetime:"300s"})}),/IAM_SCOPE_INVALID/);
 await assert.rejects(fetcher(iamUrl,{method:"POST"}),/WRITER_PROBE_REQUEST_ORDER_INVALID/);
});

test("account probe diagnostic distinguishes HTTP, transport, response and lifetime without sensitive output",async()=>{
 const fixtures:[()=>Promise<Response>,string][]=[
  [async()=>new Response("synthetic private body",{status:403}),"IAM_HTTP_403"],
  [async()=>{throw Error("IAM_TRANSPORT_FAILED");},"IAM_TRANSPORT_FAILED"],
  [async()=>new Response("synthetic invalid JSON"),"IAM_RESPONSE_INVALID"],
  [async()=>new Response(JSON.stringify({accessToken:"synthetic-private-value"})),"IAM_RESPONSE_SCHEMA_INVALID"],
  [async()=>iam(now+600000),"IAM_LIFETIME_OUT_OF_RANGE"],
  [async()=>{throw Error("synthetic private exception");},"IAM_UNCLASSIFIED"]
 ];
 for(const [fixture,code] of fixtures){
  let calls=0;
  const probe=writerServiceAccountProbe({...base,serviceAccount:"mobility-crm-writer@kairoseth-mobility-manager.iam.gserviceaccount.com",fetcher:async()=>++calls===1?sts():fixture()});
  await assert.rejects(probe(),(e:unknown)=>e instanceof Error&&e.message==="WRITER_IAM_FAILED:"+code&&isSafeWriterIamFailure(e.message));
  await assert.rejects(probe(),/WRITER_TOKEN_ALREADY_ATTEMPTED/);
  assert.equal(calls,2);
 }
 assert.equal(isSafeWriterIamFailure("WRITER_IAM_FAILED:synthetic private exception"),false);
});

test("account probe STS diagnostics are bounded and never reach IAM after failure",async()=>{
 const fixtures:[()=>Promise<Response>,string][]=[
  [async()=>new Response("synthetic private body",{status:403,headers:{"Content-Type":"text/html"}}),"STS_HTTP_403_HTML"],
  [async()=>new Response('{"error":"synthetic-private-value"}',{status:400,headers:{"Content-Type":"application/json"}}),"STS_HTTP_400_JSON"],
  [async()=>{throw Error("STS_TRANSPORT_FAILED");},"STS_TRANSPORT_FAILED"],
  [async()=>{throw Error("STS_HTTP_403_HTML");},"STS_HTTP_403_HTML"],
  [async()=>new Response("invalid JSON"),"STS_RESPONSE_INVALID"],
  [async()=>new Response('{"access_token":"synthetic-private-value"}'),"STS_RESPONSE_SCHEMA_INVALID"],
  [async()=>{throw Error("synthetic private exception");},"STS_UNCLASSIFIED"]
 ];
 for(const [fixture,code] of fixtures){
  let calls=0;
  const probe=writerServiceAccountProbe({...base,serviceAccount:"mobility-crm-writer@kairoseth-mobility-manager.iam.gserviceaccount.com",fetcher:async()=>{calls++;return fixture();}});
  await assert.rejects(probe(),(e:unknown)=>e instanceof Error&&e.message==="WRITER_STS_FAILED:"+code&&isSafeWriterStsFailure(e.message));
  await assert.rejects(probe(),/WRITER_TOKEN_ALREADY_ATTEMPTED/);
  assert.equal(calls,1);
 }
 assert.equal(isSafeWriterStsFailure("WRITER_STS_FAILED:synthetic private exception"),false);
});

test("STS 400 JSON classifier exposes only fixed OAuth codes and exact known reason",async()=>{
 const {stsOAuth400Code}=await import("../src/auth/pinned-sts-transport.ts");
 const fixtures:[string,string][]=[
  [JSON.stringify({error:"invalid_target",error_description:"synthetic private data"}),"STS_HTTP_400_JSON_INVALID_TARGET_UNSPECIFIED"],
  [JSON.stringify({error:"unauthorized_client",error_description:"The given credential is rejected by the attribute condition."}),"STS_HTTP_400_JSON_UNAUTHORIZED_CLIENT_ATTRIBUTE_CONDITION"],
  [JSON.stringify({error:"invalid_grant",error_description:"synthetic JWT"}),"STS_HTTP_400_JSON_INVALID_GRANT_UNSPECIFIED"],
  [JSON.stringify({error:"synthetic-secret",error_description:"synthetic secret"}),"STS_HTTP_400_JSON"],
  [JSON.stringify({error:"invalid_grant",error_description:"x".repeat(9000)}),"STS_HTTP_400_JSON"],
  ["invalid JSON","STS_HTTP_400_JSON"]
 ];
 for(const [body,expected] of fixtures){
  const code=stsOAuth400Code(body);
  assert.equal(code,expected);
  assert.ok(isSafeWriterStsFailure("WRITER_STS_FAILED:"+code));
  assert.ok(!code.includes("synthetic"));
 }
 assert.equal(isSafeWriterStsFailure("WRITER_STS_FAILED:STS_HTTP_400_JSON_INVALID_GRANT_SECRET"),false);
 let calls=0;
 const probe=writerServiceAccountProbe({...base,serviceAccount:"mobility-crm-writer@kairoseth-mobility-manager.iam.gserviceaccount.com",fetcher:async()=>{calls++;throw Error(stsOAuth400Code(fixtures[0][0]));}});
 await assert.rejects(probe(),/^Error: WRITER_STS_FAILED:STS_HTTP_400_JSON_INVALID_TARGET_UNSPECIFIED$/);
 assert.equal(calls,1);
});
