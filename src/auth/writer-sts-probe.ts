// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// STS-only candidate: no service account impersonation, Sheets scope or token export.
import {z} from "zod";
const ENDPOINT="https://sts.googleapis.com/v1/token";
const ACCESS="urn:ietf:params:oauth:token-type:access_token";
const audiencePattern=/^\/\/iam\.googleapis\.com\/projects\/[0-9]{6,20}\/locations\/global\/workloadIdentityPools\/mobility-writer\/providers\/private-oidc$/;
const tokenPattern=/^[A-Za-z0-9._~+\/-]{20,8192}={0,2}$/;
const schema=z.object({access_token:z.string().regex(tokenPattern),issued_token_type:z.literal(ACCESS),token_type:z.string().regex(/^Bearer$/i),expires_in:z.number().int().min(1).max(3600)});
type Options={audience:string;subject:()=>Promise<string>;fetcher?:typeof fetch};
export function writerStsProbe(o:Options):()=>Promise<{expiresInSeconds:number}>{
 if(!audiencePattern.test(o.audience))throw Error("WRITER_STS_AUDIENCE_INVALID");
 const {audience,subject}=o,fetcher=o.fetcher??fetch;
 let attempted=false;
 return async()=>{
  if(attempted)throw Error("WRITER_STS_ALREADY_ATTEMPTED");
  attempted=true;
  let assertion:string;
  try{assertion=await subject();}catch{throw Error("WRITER_STS_SUBJECT_UNAVAILABLE");}
  if(typeof assertion!=="string"||assertion.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(assertion))throw Error("WRITER_STS_SUBJECT_INVALID");
  try{
   const response=await fetcher(ENDPOINT,{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({grantType:"urn:ietf:params:oauth:grant-type:token-exchange",audience,scope:"https://www.googleapis.com/auth/cloud-platform",requestedTokenType:ACCESS,subjectTokenType:"urn:ietf:params:oauth:token-type:jwt",subjectToken:assertion}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
   if(!response.ok||!response.body){await response.body?.cancel().catch(()=>{});throw Error();}
   const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();throw Error();}chunks.push(value);}}
   finally{reader.releaseLock();}
   const parsed=schema.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
   // The federated token is never returned, logged, cached or used for another request.
   return {expiresInSeconds:parsed.expires_in};
  }catch{throw Error("WRITER_STS_PROBE_FAILED");}
 };
}
