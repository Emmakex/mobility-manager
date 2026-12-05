import assert from "node:assert/strict";
import {test} from "node:test";
import {generateKeyPairSync,verify} from "node:crypto";
import {mkdtemp,writeFile,chmod,symlink,rm,mkdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {serviceAccountToken,SHEETS_SCOPE,TOKEN_ENDPOINT} from "../src/auth/google-service-account.ts";
import {readPrivateFile} from "../src/auth/private-file.ts";
import {CrmReadError} from "../src/crm/reader.ts";
import {privateSheetsReader} from "../src/crm/private-config.ts";
const key=generateKeyPairSync("rsa",{modulusLength:2048,privateKeyEncoding:{format:"pem",type:"pkcs8"},publicKeyEncoding:{format:"pem",type:"spki"}});
const credential={type:"service_account",client_email:"synthetic@fixture-project.iam.gserviceaccount.com",private_key:key.privateKey,private_key_id:"a".repeat(40),token_uri:TOKEN_ENDPOINT};
const token="synthetic_access_token_fixture_1234";
const clock=1700000000000;
const good={access_token:token,token_type:"Bearer",expires_in:3600,scope:SHEETS_SCOPE};
function error(code:string){return (e:unknown)=>e instanceof CrmReadError&&e.code===code&&!e.message.includes(token)&&!e.message.includes("PRIVATE KEY");}
function lab(options:{credential?:object;reply?:object;status?:number}={}){
 let time=clock,calls=0;
 const provider=serviceAccountToken({now:()=>time,load:async()=>JSON.stringify(options.credential??credential),fetcher:async(input,init)=>{
   calls++;assert.equal(input,TOKEN_ENDPOINT);assert.equal(init?.method,"POST");assert.equal(init?.redirect,"error");
   const p=new URLSearchParams(String(init?.body));assert.equal(p.get("grant_type"),"urn:ietf:params:oauth:grant-type:jwt-bearer");
   const [header,payload,signature]=p.get("assertion")!.split(".");
   assert.deepEqual(JSON.parse(Buffer.from(header,"base64url").toString()),{alg:"RS256",typ:"JWT",kid:credential.private_key_id});
   assert.deepEqual(JSON.parse(Buffer.from(payload,"base64url").toString()),{iss:credential.client_email,scope:SHEETS_SCOPE,aud:TOKEN_ENDPOINT,iat:Math.floor(time/1000),exp:Math.floor(time/1000)+300});
   assert.ok(verify("RSA-SHA256",Buffer.from(header+"."+payload),key.publicKey,Buffer.from(signature,"base64url")));
   return Response.json(options.reply??good,{status:options.status??200});
 }});
 return {provider,calls:()=>calls,advance:(n:number)=>{time+=n;}};
}
test("JWT signature and exact read-only claims; cache until refresh window",async()=>{
 const l=lab();assert.equal(await l.provider(),token);assert.equal(await l.provider(),token);assert.equal(l.calls(),1);
 l.advance(3540000);assert.equal(await l.provider(),token);assert.equal(l.calls(),2);
});
test("concurrent token requests share one exchange",async()=>{const l=lab();assert.deepEqual(await Promise.all([l.provider(),l.provider(),l.provider()]),[token,token,token]);assert.equal(l.calls(),1);});
test("arbitrary token URI rejected before network",async()=>{const l=lab({credential:{...credential,token_uri:"https://example.invalid"}});await assert.rejects(l.provider,error("INVALID_CREDENTIAL"));assert.equal(l.calls(),0);});
test("invalid private key rejected",async()=>{const l=lab({credential:{...credential,private_key:"not a key"}});await assert.rejects(l.provider,error("INVALID_CREDENTIAL"));assert.equal(l.calls(),0);});
test("broader scope in provider response rejected",async()=>{await assert.rejects(lab({reply:{...good,scope:"https://www.googleapis.com/auth/spreadsheets"}}).provider,error("AUTH_SCOPE_MISMATCH"));});
test("invalid token lifetime and type rejected",async()=>{for(const r of [{...good,expires_in:7200},{...good,token_type:"Basic"},{...good,access_token:"bad"}])await assert.rejects(lab({reply:r}).provider,error("AUTH_INVALID_RESPONSE"));});
test("provider denial and throttling are redacted; rejected exchange not cached",async()=>{const l=lab({status:403});await assert.rejects(l.provider,error("AUTH_DENIED"));await assert.rejects(l.provider,error("AUTH_DENIED"));assert.equal(l.calls(),2);await assert.rejects(lab({status:429}).provider,error("AUTH_RATE_LIMITED"));});
test("failed refresh cannot serve cached expired token",async()=>{
 let time=clock,calls=0;const p=serviceAccountToken({now:()=>time,load:async()=>JSON.stringify(credential),fetcher:async()=>++calls===1?Response.json(good):new Response("secret error",{status:503})});
 assert.equal(await p(),token);time+=3600001;await assert.rejects(p,error("AUTH_UNAVAILABLE"));
});
test("private files reject symlinks, loose permissions, directories and size",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"mobility-auth-"));
 try{const p=join(dir,"token");await writeFile(p,token,{mode:0o600});assert.equal(await readPrivateFile(p,8192),token);
 await chmod(p,0o644);await assert.rejects(()=>readPrivateFile(p,8192),error("INVALID_CREDENTIAL"));await chmod(p,0o600);
 const link=join(dir,"link");await symlink(p,link);await assert.rejects(()=>readPrivateFile(link,8192),error("INVALID_CREDENTIAL"));
 await mkdir(join(dir,"folder"));await assert.rejects(()=>readPrivateFile(join(dir,"folder"),8192),error("INVALID_CREDENTIAL"));
 await assert.rejects(()=>readPrivateFile(p,20),error("INVALID_CREDENTIAL"));
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("credential modes exclusive; no ambient fallback",()=>{const base={MOBILITY_CRM_WORKBOOK_ID:"synthetic_fixture_workbook_00000000"};assert.throws(()=>privateSheetsReader(base),error("INVALID_CONFIGURATION"));assert.throws(()=>privateSheetsReader({...base,MOBILITY_CRM_TOKEN_FILE:"/tmp/token",MOBILITY_CRM_SERVICE_ACCOUNT_FILE:"/tmp/key"}),error("INVALID_CONFIGURATION"));assert.throws(()=>privateSheetsReader({...base,MOBILITY_CRM_SERVICE_ACCOUNT_FILE:"relative.json"}),error("INVALID_CONFIGURATION"));});
