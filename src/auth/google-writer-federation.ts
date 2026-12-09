// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Isolated candidate only: no production entry point, provisioning or credentials.
import {z} from "zod";
const STS="https://sts.googleapis.com/v1/token";
const IAM="https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/";
const SCOPE="https://www.googleapis.com/auth/spreadsheets";
const ACCESS="urn:ietf:params:oauth:token-type:access_token";
const TOKEN=/^[A-Za-z0-9._~+\/-]{20,8192}={0,2}$/;
const audiencePattern=/^\/\/iam\.googleapis\.com\/projects\/[0-9]{6,20}\/locations\/global\/workloadIdentityPools\/mobility-writer\/providers\/private-oidc$/;
const accountPattern=/^mobility-crm-writer@[a-z][a-z0-9-]{4,29}\.iam\.gserviceaccount\.com$/;
const sts=z.object({access_token:z.string().regex(TOKEN),issued_token_type:z.literal(ACCESS),token_type:z.string().regex(/^Bearer$/i),expires_in:z.number().int().min(60).max(3600)});
const iam=z.object({accessToken:z.string().regex(TOKEN),expireTime:z.string().datetime({offset:true})});
type Options={audience:string;serviceAccount:string;subject:()=>Promise<string>;fetcher?:typeof fetch;now?:()=>number};
async function json(response:Response,stage:string):Promise<unknown>{
 if(!response.ok||!response.body){await response.body?.cancel().catch(()=>{});throw Error(stage);}
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();throw Error(stage);}chunks.push(value);}}
 finally{reader.releaseLock();}
 try{return JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{throw Error(stage);}
}
// The trusted runtime must supply a separately verified writer assertion.
// Google must enforce exact writer subject/client/issuer and separate pool.
export function isolatedWriterToken(o:Options):()=>Promise<string>{
 if(!audiencePattern.test(o.audience)||!accountPattern.test(o.serviceAccount))throw Error("WRITER_CONFIG_INVALID");
 const {audience,serviceAccount,subject}=o,fetcher=o.fetcher??fetch,now=o.now??Date.now;
 let used=false;
 return async()=>{
  if(used)throw Error("WRITER_TOKEN_ALREADY_ATTEMPTED");
  used=true; // No retry, even after ambiguous transport failure. No shared cache.
  let assertion:string;
  try{assertion=await subject();}catch{throw Error("WRITER_SUBJECT_UNAVAILABLE");}
  if(typeof assertion!=="string"||assertion.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(assertion))throw Error("WRITER_SUBJECT_INVALID");
  let intermediate:string;
  try{
   const r=await fetcher(STS,{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({grantType:"urn:ietf:params:oauth:grant-type:token-exchange",audience,scope:"https://www.googleapis.com/auth/cloud-platform",requestedTokenType:ACCESS,subjectTokenType:"urn:ietf:params:oauth:token-type:jwt",subjectToken:assertion}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
   const p=sts.safeParse(await json(r,"WRITER_STS_FAILED"));if(!p.success)throw Error("WRITER_STS_FAILED");intermediate=p.data.access_token;
  }catch{throw Error("WRITER_STS_FAILED");}
  try{
   const started=now();if(!Number.isSafeInteger(started)||started<=0)throw Error("WRITER_CLOCK_INVALID");
   const r=await fetcher(IAM+encodeURIComponent(serviceAccount)+":generateAccessToken",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json",Authorization:"Bearer "+intermediate},body:JSON.stringify({scope:[SCOPE],lifetime:"600s"}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
   const p=iam.safeParse(await json(r,"WRITER_IAM_FAILED"));if(!p.success)throw Error("WRITER_IAM_FAILED");
   const current=now(),expiry=Date.parse(p.data.expireTime);
   if(!Number.isSafeInteger(current)||current<started||!Number.isFinite(expiry)||expiry<=current+60000||expiry>started+630000)throw Error("WRITER_IAM_FAILED");
   return p.data.accessToken;
  }catch{throw Error("WRITER_IAM_FAILED");}
 };
}
