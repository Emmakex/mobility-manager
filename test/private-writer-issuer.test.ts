// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import assert from "node:assert/strict";
import {test} from "node:test";
import {generateKeyPairSync,sign} from "node:crypto";
import {privateWriterIssuerSubject} from "../src/auth/private-writer-issuer.ts";
import {privateIssuerSubject} from "../src/auth/private-issuer.ts";
import {CrmReadError} from "../src/crm/reader.ts";
const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const issuer="https://mobility-issuer.kairoseth.com/realms/mobility-workload",clientId="mobility-writer-workload",audience="mobility-google-wif-writer";
const subject="f0000000-0000-4000-8000-000000000001",now=1700000000,secret="a".repeat(64),kid="fixture-key";
const identity={issuer,clientId,audience,subject,jwks:{keys:[{...publicKey.export({format:"jwk"}),kid,use:"sig",alg:"RS256"}]}};
const config={clientId,clientSecret:secret,issuer,audience};
function jwt(overrides:Record<string,unknown>={},badSignature=false){
  const h=Buffer.from(JSON.stringify({alg:"RS256",kid})).toString("base64url"),p=Buffer.from(JSON.stringify({iss:issuer,azp:clientId,aud:audience,sub:subject,iat:now,exp:now+300,...overrides})).toString("base64url");
  return h+"."+p+"."+(badSignature?Buffer.from("bad").toString("base64url"):sign("RSA-SHA256",Buffer.from(h+"."+p),privateKey).toString("base64url"));
}
const err=(code:string)=>(e:unknown)=>e instanceof CrmReadError&&e.code===code&&!JSON.stringify(e).includes(secret);
function lab(token=jwt(),configValue:unknown=config,identityValue:unknown=identity){
  let calls=0;
  const provider=privateWriterIssuerSubject({now:()=>now*1000,loadClient:async()=>JSON.stringify(configValue),loadIdentity:async()=>JSON.stringify(identityValue),loadCa:async()=>"-----BEGIN CERTIFICATE-----fixture",issue:async(s,ca)=>{calls++;assert.equal(s,secret);assert.ok(ca.startsWith("-----BEGIN CERTIFICATE-----"));return {access_token:token,token_type:"Bearer"};}});
  return {provider,calls:()=>calls};
}
test("private writer issuer accepts verified dedicated signed assertion and fetches anew",async()=>{const l=lab();assert.equal(await l.provider(),jwt());await l.provider();assert.equal(l.calls(),2);});
test("private writer issuer rejects invalid signature, audience, issuer, subject, client and expiry",async()=>{for(const t of [jwt({},true),jwt({aud:"wrong"}),jwt({aud:[audience,"other"]}),jwt({iss:"https://other.invalid"}),jwt({sub:"wrong"}),jwt({azp:"wrong"}),jwt({exp:now-1}),jwt({exp:now+301}),jwt({nbf:now+100})])await assert.rejects(lab(t).provider,err("ISSUER_INVALID_ASSERTION"));});
test("private writer issuer rejects arbitrary configuration and keys before network",async()=>{for(const l of [lab(jwt(),{...config,issuer:"https://other.invalid"}),lab(jwt(),config,{...identity,jwks:{keys:[{...identity.jwks.keys[0],d:"private"}]}})]){await assert.rejects(l.provider,err("ISSUER_INVALID_CONFIG"));assert.equal(l.calls(),0);}});

test("runtime client config rejects admin credential fields",async()=>{const l=lab(jwt(),{...config,adminPassword:"synthetic-secret"});await assert.rejects(l.provider,err("ISSUER_INVALID_CONFIG"));assert.equal(l.calls(),0);});

test("writer rejects real-shaped reader configuration and signed reader claims",async()=>{
 const readerClient="mobility-workload",readerAud="mobility-google-wif";
 const readerSubject="f0000000-0000-4000-8000-000000000002";
 const readerConfig={...config,clientId:readerClient,audience:readerAud};
 const readerIdentity={...identity,clientId:readerClient,audience:readerAud,subject:readerSubject};
 const readerJwt=jwt({azp:readerClient,aud:readerAud,sub:readerSubject});
 const l=lab(readerJwt,readerConfig,readerIdentity);
 await assert.rejects(l.provider,err("ISSUER_INVALID_CONFIG"));assert.equal(l.calls(),0);
 await assert.rejects(lab(readerJwt).provider,err("ISSUER_INVALID_ASSERTION"));
 const read=privateIssuerSubject({now:()=>now*1000,loadClient:async()=>JSON.stringify(readerConfig),loadIdentity:async()=>JSON.stringify(readerIdentity),loadCa:async()=>"-----BEGIN CERTIFICATE-----fixture",issue:async()=>({access_token:jwt(),token_type:"Bearer"})});
 await assert.rejects(read,err("ISSUER_INVALID_ASSERTION"));
});
