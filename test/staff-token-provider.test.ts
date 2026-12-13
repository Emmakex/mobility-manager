// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import test from "node:test";
import assert from "node:assert/strict";
import {validateStaffToken,STAFF_CLIENT,STAFF_AUDIENCE,staffRuntimeConfig} from "../src/auth/staff-token-provider.ts";
import {WEB_ISSUER} from "../src/auth/web-access.ts";
const subject="11111111-1111-4111-8111-111111111111",now=1800000000000;
const claims={iss:WEB_ISSUER,azp:STAFF_CLIENT,sub:subject,aud:STAFF_AUDIENCE,scope:"kc-admin-api",iat:now/1000,exp:now/1000+300};
const fixture=(extra:Record<string,unknown>={})=>({access_token:"e30."+Buffer.from(JSON.stringify({...claims,...extra})).toString("base64url")+".fixture",token_type:"Bearer",expires_in:300});
test("staff token contract rejects wrong audience, client, subject, scope, role or lifetime",()=>{
 const valid=fixture();assert.equal(validateStaffToken(valid,subject,now),valid.access_token);
 for(const extra of [{aud:"account"},{aud:[STAFF_AUDIENCE,"account"]},{azp:"admin-cli"},{sub:"22222222-2222-4222-8222-222222222222"},{scope:"openid"},{scope:"kc-admin-api openid"},{resource_access:{"realm-management":{roles:["manage-users"]}}},{exp:now/1000+901},{exp:now/1000+5}]){
  assert.throws(()=>validateStaffToken(fixture(extra),subject,now));
 }
});
test("staff configuration forbids overlapping identities and extra credential fields",()=>{
 const c={ownerSubject:subject,groupId:"22222222-2222-4222-8222-222222222222",serviceSubject:"33333333-3333-4333-8333-333333333333",clientSecret:"a".repeat(64)};
 assert.deepEqual(staffRuntimeConfig.parse(c),c);
 assert.throws(()=>staffRuntimeConfig.parse({...c,serviceSubject:subject}));
 assert.throws(()=>staffRuntimeConfig.parse({...c,adminPassword:"fixture"}));
});
