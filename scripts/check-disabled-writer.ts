// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Fixed transient systemd unit, issuer denial only. No CRM data or Google requests.
import {access,constants} from "node:fs/promises";
import {join} from "node:path";
import {readPrivateFile} from "../src/auth/private-file.ts";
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
 if(process.argv.length!==2||!dir||dir!=="/run/credentials/mobility-writer-denial.service"||typeof process.getuid!=="function"||process.getuid()===0)throw Error("WRITER_RUNTIME_INVALID");
 await requireUnreadable("/etc/mobility-runtime/credentials/client.json");
 await requireUnreadable("/home/ubuntu/.mobility-identity-staging/config.json");
 await requireUnreadable("/home/ubuntu/.mobility-writer-staging/client.json");
 const subject=privateWriterIssuerSubject({
  loadClient:()=>readPrivateFile(join(dir,"client.json"),32768),
  loadIdentity:()=>readPrivateFile(join(dir,"public-identity.json"),32768),
  loadCa:()=>readPrivateFile(join(dir,"tls.crt"),32768)
 });
 await assertDisabledWriter(subject);
 console.log("MOBILITY_WRITER_TRANSIENT_DENIAL_OK");
 console.log("NO_GOOGLE_REQUESTS");
 console.log("NO_CRM_WRITES");
}catch(e){
 const allowed=["WRITER_RUNTIME_INVALID","WRITER_ISOLATION_INCONCLUSIVE","WRITER_FOREIGN_CREDENTIAL_READABLE","WRITER_DENIAL_INCONCLUSIVE","WRITER_UNEXPECTED_ASSERTION"];
 const code=e instanceof Error&&allowed.includes(e.message)?e.message:"WRITER_PROBE_FAILED";
 console.error(code);process.exitCode=1;
}
