// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Fixed transient systemd unit: denial or explicit issuer-only signature verification. No Google or CRM.
import {access,constants} from "node:fs/promises";
import {readWriterSystemCredential} from "../src/auth/writer-system-credential.ts";
import {CrmReadError} from "../src/crm/reader.ts";
import {privateWriterIssuerSubject} from "../src/auth/private-writer-issuer.ts";
import {assertDisabledWriter} from "../src/auth/writer-denial.ts";

async function requireUnreadable(path:string){
 try{await access(path,constants.R_OK);}catch(e){
  if(e&&typeof e==="object"&&"code" in e&&["EACCES","EPERM","ENOENT"].includes(String(e.code)))return;
  throw Error("WRITER_ISOLATION_INCONCLUSIVE");
 }
 throw Error("WRITER_FOREIGN_CREDENTIAL_READABLE");
}
try{
 const dir=process.env.CREDENTIALS_DIRECTORY;
 const issuerOnly=process.argv.length===3&&process.argv[2]==="--issuer-only";
 if((process.argv.length!==2&&!issuerOnly)||!dir||dir!=="/run/credentials/mobility-writer-denial.service"||typeof process.getuid!=="function"||process.getuid()===0)throw Error("WRITER_RUNTIME_INVALID");
 await requireUnreadable("/etc/mobility-runtime/credentials/client.json");
 await requireUnreadable("/home/ubuntu/.mobility-identity-staging/config.json");
 await requireUnreadable("/home/ubuntu/.mobility-writer-staging/client.json");
 const loaded=async(name:"client.json"|"public-identity.json"|"tls.crt")=>{
  try{return await readWriterSystemCredential(name);}
  catch(e){
   const codes=["WRITER_CREDENTIAL_CONTEXT","WRITER_CREDENTIAL_DIRECTORY","WRITER_CREDENTIAL_METADATA","WRITER_CREDENTIAL_SIZE"];
   console.error("WRITER_CREDENTIAL_CHECK="+name+":"+(e instanceof Error&&codes.includes(e.message)?e.message:"READ_FAILED"));
   throw Error("WRITER_CREDENTIAL_LOAD_FAILED");
  }
 };
 const client=await loaded("client.json"),identity=await loaded("public-identity.json"),ca=await loaded("tls.crt");
 console.log("WRITER_SYSTEMD_CREDENTIALS_LOADED");
 const subject=privateWriterIssuerSubject({loadClient:async()=>client,loadIdentity:async()=>identity,loadCa:async()=>ca});
 const checkedSubject=async()=>{
  try{return await subject();}
  catch(e){
   const codes=["ISSUER_DENIED","ISSUER_INVALID_CONFIG","ISSUER_INVALID_RESPONSE","ISSUER_INVALID_ASSERTION","ISSUER_UNAVAILABLE"];
   console.log("WRITER_ISSUER_RESULT="+(e instanceof CrmReadError&&codes.includes(e.code)?e.code:"UNKNOWN"));
   throw e;
  }
 };
 if(issuerOnly){
  // The verifier checks the signature, exact issuer, client, audience, subject and lifetime.
  // Never export the assertion, including on failure. No Google exchange.
  await checkedSubject();
  console.log("MOBILITY_WRITER_ISSUER_ASSERTION_VERIFIED");
 }else{
  await assertDisabledWriter(checkedSubject);
  console.log("MOBILITY_WRITER_TRANSIENT_DENIAL_OK");
 }
 console.log("NO_GOOGLE_REQUESTS");
 console.log("NO_CRM_WRITES");
}catch(e){
 const allowed=["WRITER_CREDENTIAL_LOAD_FAILED","WRITER_RUNTIME_INVALID","WRITER_ISOLATION_INCONCLUSIVE","WRITER_FOREIGN_CREDENTIAL_READABLE","WRITER_DENIAL_INCONCLUSIVE","WRITER_UNEXPECTED_ASSERTION"];
 const code=e instanceof Error&&allowed.includes(e.message)?e.message:"WRITER_PROBE_FAILED";
 console.error(code);process.exitCode=1;
}
