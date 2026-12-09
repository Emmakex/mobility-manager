// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import {test} from "node:test";
import assert from "node:assert/strict";
import {writerStsProbe} from "../src/auth/writer-sts-probe.ts";
const audience="//iam.googleapis.com/projects/123456789/locations/global/workloadIdentityPools/mobility-writer/providers/private-oidc";
const assertion="synthetic.jwt.assertion";
const fixture={access_token:"synthetic-federated-token",issued_token_type:"urn:ietf:params:oauth:token-type:access_token",token_type:"Bearer",expires_in:300};
test("STS-only probe returns lifetime, not token, and never invokes IAM or Sheets",async()=>{
 let calls=0;
 const probe=writerStsProbe({audience,subject:async()=>assertion,fetcher:async(url,init)=>{
  calls++;assert.equal(url,"https://sts.googleapis.com/v1/token");
  assert.equal(init?.method,"POST");assert.equal(init?.redirect,"error");
  assert.equal(new Headers(init?.headers).get("authorization"),null);
  const body=JSON.parse(String(init?.body));
  assert.equal(body.audience,audience);assert.equal(body.subjectToken,assertion);
  assert.equal(body.scope,"https://www.googleapis.com/auth/cloud-platform");
  return new Response(JSON.stringify(fixture));
 }});
 assert.deepEqual(await probe(),{expiresInSeconds:300});
 await assert.rejects(probe(),/WRITER_STS_ALREADY_ATTEMPTED/);assert.equal(calls,1);
});
test("rejects foreign audience, malformed assertion and redacts failed response",async()=>{
 let calls=0;
 const fetcher:typeof fetch=async()=>{calls++;return new Response("sensitive fixture",{status:403});};
 assert.throws(()=>writerStsProbe({audience:audience.replace("mobility-writer","mobility-ovh"),subject:async()=>assertion,fetcher}),/WRITER_STS_AUDIENCE_INVALID/);
 await assert.rejects(writerStsProbe({audience,subject:async()=>"bad",fetcher})(),/WRITER_STS_SUBJECT_INVALID/);
 assert.equal(calls,0);
 const probe=writerStsProbe({audience,subject:async()=>assertion,fetcher});
 await assert.rejects(probe(),/^Error: WRITER_STS_PROBE_FAILED$/);
 await assert.rejects(probe(),/WRITER_STS_ALREADY_ATTEMPTED/);assert.equal(calls,1);
});
test("malformed or overlong STS expiry is inconclusive, never success",async()=>{
 for(const expiry of [0,3601,"300"]){
  const probe=writerStsProbe({audience,subject:async()=>assertion,fetcher:async()=>new Response(JSON.stringify({...fixture,expires_in:expiry}))});
  await assert.rejects(probe(),/WRITER_STS_PROBE_FAILED/);
 }
});
