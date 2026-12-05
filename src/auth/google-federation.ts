import {z} from "zod";
import {CrmReadError} from "../crm/reader.ts";
import {SHEETS_SCOPE} from "./google-service-account.ts";

const STS="https://sts.googleapis.com/v1/token";
const IAM="https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/";
const JWT_TYPE="urn:ietf:params:oauth:token-type:jwt";
const ACCESS_TYPE="urn:ietf:params:oauth:token-type:access_token";
const TOKEN_PATTERN=/^[A-Za-z0-9._~+\/-]{20,8192}={0,2}$/;
const pathPattern=/^\/\/iam\.googleapis\.com\/projects\/[0-9]{6,20}\/locations\/global\/workloadIdentityPools\/[a-z][a-z0-9-]{3,31}\/providers\/[a-z][a-z0-9-]{3,31}$/;
const saPattern=/^mobility-crm-reader@[a-z][a-z0-9-]{4,29}\.iam\.gserviceaccount\.com$/;
const jwtPattern=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const stsSchema=z.object({access_token:z.string().regex(TOKEN_PATTERN),issued_token_type:z.literal(ACCESS_TYPE),token_type:z.string().regex(/^Bearer$/i),expires_in:z.number().int().min(60).max(3600)});
const iamSchema=z.object({accessToken:z.string().regex(TOKEN_PATTERN),expireTime:z.string().datetime({offset:true})});
type Options={audience:string;serviceAccount:string;subject:()=>Promise<string>;fetcher?:typeof fetch;now?:()=>number};
function fail(code:string):never {throw new CrmReadError(code);}
async function responseJson(res:Response,stage:"STS"|"IAM"):Promise<unknown>{
  if(!res.ok){
    await res.body?.cancel().catch(()=>{});
    fail(stage+(res.status===429?"_RATE_LIMITED":res.status===400||res.status===401||res.status===403?"_DENIED":"_UNAVAILABLE"));
  }
  if(!res.body)fail(stage+"_INVALID_RESPONSE");
  const reader=res.body.getReader(), chunks:Uint8Array[]=[];let total=0;
  try{
    while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>16384){await reader.cancel();fail(stage+"_INVALID_RESPONSE");}chunks.push(value);}
  }finally{reader.releaseLock();}
  try{return JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{fail(stage+"_INVALID_RESPONSE");}
}
// Google verifies the external signed JWT against the configured provider and its conditions.
// The local caller must obtain a fresh dedicated workload assertion from a trusted issuer.
// No service-account key, no arbitrary endpoints or scopes, no ambient credentials.
export function federatedSheetsToken(options:Options):()=>Promise<string>{
  if(!pathPattern.test(options.audience)||!saPattern.test(options.serviceAccount))fail("INVALID_FEDERATION_CONFIGURATION");
  const audience=options.audience,sa=options.serviceAccount,fetcher=options.fetcher??fetch,now=options.now??Date.now;
  let cache:{token:string;issuedAt:number;expiresAt:number}|undefined;
  let pending:Promise<string>|undefined;
  async function exchange(){
    let subject:string;
    try{subject=(await options.subject()).trim();}catch{fail("FEDERATION_SUBJECT_UNAVAILABLE");}
    if(subject.length>16384||!jwtPattern.test(subject))fail("INVALID_FEDERATION_SUBJECT");
    let federated:string;
    try{
      const res=await fetcher(STS,{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({
        grantType:"urn:ietf:params:oauth:grant-type:token-exchange",
        audience,scope:"https://www.googleapis.com/auth/cloud-platform",
        requestedTokenType:ACCESS_TYPE,subjectTokenType:JWT_TYPE,subjectToken:subject
      }),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
      const parsed=stsSchema.safeParse(await responseJson(res,"STS"));
      if(!parsed.success)fail("STS_INVALID_RESPONSE");
      federated=parsed.data.access_token;
    }catch(e){if(e instanceof CrmReadError)throw e;fail("STS_UNAVAILABLE");}
    try{
      const started=now();
      if(!Number.isSafeInteger(started)||started<=0)fail("AUTH_CLOCK_INVALID");
      const res=await fetcher(IAM+encodeURIComponent(sa)+":generateAccessToken",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json",Authorization:"Bearer "+federated},body:JSON.stringify({scope:[SHEETS_SCOPE],lifetime:"600s"}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
      const parsed=iamSchema.safeParse(await responseJson(res,"IAM"));
      if(!parsed.success)fail("IAM_INVALID_RESPONSE");
      const expiry=Date.parse(parsed.data.expireTime),current=now();
      if(!Number.isFinite(expiry)||current<started||expiry<=current+60000||expiry>current+630000)fail("IAM_INVALID_EXPIRY");
      cache={token:parsed.data.accessToken,issuedAt:started,expiresAt:Math.min(expiry,started+600000)};
      return cache.token;
    }catch(e){if(e instanceof CrmReadError)throw e;fail("IAM_UNAVAILABLE");}
  }
  return async()=>{
    const time=now();
    if(cache&&time>=cache.issuedAt&&time+60000<cache.expiresAt)return cache.token;
    if(!pending){cache=undefined;pending=exchange().finally(()=>{pending=undefined;});}
    return pending;
  };
}
