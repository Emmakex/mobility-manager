// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Isolated candidate only: no production entry point, provisioning or credentials.
import {z} from "zod";
const STS="https://sts.googleapis.com/v1/token";
const IAM="https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/";
const SCOPE="https://www.googleapis.com/auth/spreadsheets";
const PROBE_SCOPE="https://www.googleapis.com/auth/userinfo.email";
const PROBE_ACCOUNT="mobility-crm-writer@kairoseth-mobility-manager.iam.gserviceaccount.com";
const ACCESS="urn:ietf:params:oauth:token-type:access_token";
const TOKEN=/^[A-Za-z0-9._~+\/-]{20,8192}={0,2}$/;
const audiencePattern=/^\/\/iam\.googleapis\.com\/projects\/[0-9]{6,20}\/locations\/global\/workloadIdentityPools\/mobility-writer\/providers\/private-oidc$/;
const accountPattern=/^mobility-crm-writer@[a-z][a-z0-9-]{4,29}\.iam\.gserviceaccount\.com$/;
const sts=z.object({access_token:z.string().regex(TOKEN),issued_token_type:z.literal(ACCESS),token_type:z.string().regex(/^Bearer$/i),expires_in:z.number().int().min(60).max(3600)});
const iam=z.object({accessToken:z.string().regex(TOKEN),expireTime:z.string().datetime({offset:true})});
const STS_DETAILS=new Set(["STS_REQUEST_INVALID","STS_TRANSPORT_FAILED","STS_RESPONSE_TOO_LARGE","STS_RESPONSE_FAILED","STS_RESPONSE_INVALID","STS_RESPONSE_SCHEMA_INVALID","STS_UNCLASSIFIED",...([400,401,403,404,408,409,429,500,502,503,504,"OTHER"].flatMap(n=>["JSON","HTML","OTHER"].map(t=>"STS_HTTP_"+n+"_"+t)))]);
function allowedStsDetail(code:string):boolean{
 return STS_DETAILS.has(code)||/^STS_HTTP_400_JSON_(?:INVALID_REQUEST|INVALID_GRANT|INVALID_TARGET|INVALID_SCOPE|INVALID_CLIENT|UNAUTHORIZED_CLIENT|UNSUPPORTED_GRANT_TYPE|UNSUPPORTED_TOKEN_TYPE|ACCESS_DENIED|SERVER_ERROR|TEMPORARILY_UNAVAILABLE)_(?:ATTRIBUTE_CONDITION|UNSPECIFIED)$/.test(code);
}
export function safeWriterStsFailure(e:unknown):string{
 const code=e instanceof Error?e.message:"";
 return "WRITER_STS_FAILED:"+(allowedStsDetail(code)?code:"STS_UNCLASSIFIED");
}
export function isSafeWriterStsFailure(code:string):boolean{
 const prefix="WRITER_STS_FAILED:";
 return code.startsWith(prefix)&&allowedStsDetail(code.slice(prefix.length));
}
const IAM_DETAILS=new Set(["IAM_REQUEST_INVALID","IAM_SCOPE_INVALID","IAM_TRANSPORT_FAILED","IAM_RESPONSE_TOO_LARGE","IAM_RESPONSE_FAILED","IAM_HTTP_OTHER",...([400,401,403,404,408,409,429,500,502,503,504].map(n=>"IAM_HTTP_"+n)),"IAM_RESPONSE_INVALID","IAM_RESPONSE_SCHEMA_INVALID","IAM_CLOCK_INVALID","IAM_EXPIRY_INVALID","IAM_LIFETIME_OUT_OF_RANGE"]);
export function safeWriterIamFailure(e:unknown):string{
 const code=e instanceof Error?e.message:"";
 return "WRITER_IAM_FAILED:"+(IAM_DETAILS.has(code)?code:"IAM_UNCLASSIFIED");
}
export function isSafeWriterIamFailure(code:string):boolean{
 const prefix="WRITER_IAM_FAILED:";
 return code.startsWith(prefix)&&(IAM_DETAILS.has(code.slice(prefix.length))||code===prefix+"IAM_UNCLASSIFIED");
}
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
function writerExchange(o:Options,scope:typeof SCOPE|typeof PROBE_SCOPE,lifetime:300|600):()=>Promise<{token:string;expiresInSeconds:number}>{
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
   if(!r.ok){
    const status=[400,401,403,404,408,409,429,500,502,503,504].includes(r.status)?r.status:"OTHER";
    const type=(r.headers.get("content-type")??"").toLowerCase();
    await r.body?.cancel().catch(()=>{});
    throw Error("STS_HTTP_"+status+"_"+(type.startsWith("application/json")?"JSON":type.startsWith("text/html")?"HTML":"OTHER"));
   }
   let payload:unknown;
   try{payload=await json(r,"STS_RESPONSE_INVALID");}catch{throw Error("STS_RESPONSE_INVALID");}
   const p=sts.safeParse(payload);if(!p.success)throw Error("STS_RESPONSE_SCHEMA_INVALID");intermediate=p.data.access_token;
  }catch(e){throw Error(safeWriterStsFailure(e));}
  try{
   const started=now();if(!Number.isSafeInteger(started)||started<=0)throw Error("IAM_CLOCK_INVALID");
   const r=await fetcher(IAM+encodeURIComponent(serviceAccount)+":generateAccessToken",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json",Authorization:"Bearer "+intermediate},body:JSON.stringify({scope:[scope],lifetime:lifetime+"s"}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
   if(!r.ok){const status=r.status;await r.body?.cancel().catch(()=>{});throw Error(IAM_DETAILS.has("IAM_HTTP_"+status)?"IAM_HTTP_"+status:"IAM_HTTP_OTHER");}
   let payload:unknown;
   try{payload=await json(r,"IAM_RESPONSE_INVALID");}catch{throw Error("IAM_RESPONSE_INVALID");}
   const p=iam.safeParse(payload);if(!p.success)throw Error("IAM_RESPONSE_SCHEMA_INVALID");
   const current=now(),expiry=Date.parse(p.data.expireTime);
   if(!Number.isSafeInteger(current)||current<started)throw Error("IAM_CLOCK_INVALID");
   if(!Number.isFinite(expiry))throw Error("IAM_EXPIRY_INVALID");
   if(expiry<=current+60000||expiry>started+lifetime*1000+30000)throw Error("IAM_LIFETIME_OUT_OF_RANGE");
   return {token:p.data.accessToken,expiresInSeconds:Math.floor((expiry-current)/1000)};
  }catch(e){throw Error(safeWriterIamFailure(e));}
 };
}

// Preserve the existing future writer contract; not connected to production.
export function isolatedWriterToken(o:Options):()=>Promise<string>{
 const exchange=writerExchange(o,SCOPE,600);
 return async()=> (await exchange()).token;
}
// Deliberately separate probe: a fixed non-Sheets scope and exact account.
// No downstream call, token return, persistence or export.
export function writerServiceAccountProbe(o:Options):()=>Promise<{expiresInSeconds:number}>{
 if(o.serviceAccount!==PROBE_ACCOUNT)throw Error("WRITER_PROBE_ACCOUNT_INVALID");
 const exchange=writerExchange(o,PROBE_SCOPE,300);
 return async()=>{const result=await exchange();return {expiresInSeconds:result.expiresInSeconds};};
}
