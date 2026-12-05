import {createPrivateKey,sign} from "node:crypto";
import {z} from "zod";
import {CrmReadError} from "../crm/reader.ts";
export const SHEETS_SCOPE="https://www.googleapis.com/auth/spreadsheets.readonly";
export const TOKEN_ENDPOINT="https://oauth2.googleapis.com/token";
const credentials=z.object({type:z.literal("service_account"),client_email:z.string().regex(/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+\.iam\.gserviceaccount\.com$/).max(254),private_key:z.string().max(12000),private_key_id:z.string().regex(/^[a-fA-F0-9]{40}$/),token_uri:z.literal(TOKEN_ENDPOINT)});
const tokenPattern=/^[A-Za-z0-9._~+\/-]{20,8192}={0,2}$/;
const reply=z.object({access_token:z.string().regex(tokenPattern),token_type:z.string().regex(/^Bearer$/i),expires_in:z.number().int().min(120).max(3600),scope:z.string().optional()});
const encode=(value:object)=>Buffer.from(JSON.stringify(value)).toString("base64url");
function fail(code:string):never{throw new CrmReadError(code);}
type Options={load:()=>Promise<string>;fetcher?:typeof fetch;now?:()=>number};

// Dedicated service account fallback for private staging. Prefer keyless identity federation
// if available. No delegated subject, arbitrary scope, arbitrary endpoint or secret in errors.
export function serviceAccountToken(options:Options):()=>Promise<string>{
  let cached:{token:string;expiresAt:number}|undefined;
  let pending:Promise<string>|undefined;
  const now=options.now??Date.now;
  async function exchange(){
    let assertion:string;
    const issuedAt=Math.floor(now()/1000);
    if(!Number.isSafeInteger(issuedAt)||issuedAt<=0)fail("AUTH_CLOCK_INVALID");
    try{
      const parsed=credentials.safeParse(JSON.parse(await options.load()));
      if(!parsed.success)fail("INVALID_CREDENTIAL");
      const c=parsed.data;
      if(!c.private_key.startsWith("-----BEGIN PRIVATE KEY-----"))fail("INVALID_CREDENTIAL");
      const key=createPrivateKey(c.private_key);
      if(key.asymmetricKeyType!=="rsa"||(key.asymmetricKeyDetails?.modulusLength??0)<2048)fail("INVALID_CREDENTIAL");
      const unsigned=encode({alg:"RS256",typ:"JWT",kid:c.private_key_id})+"."+encode({iss:c.client_email,scope:SHEETS_SCOPE,aud:TOKEN_ENDPOINT,iat:issuedAt,exp:issuedAt+300});
      assertion=unsigned+"."+sign("RSA-SHA256",Buffer.from(unsigned),key).toString("base64url");
    }catch{fail("INVALID_CREDENTIAL");}
    try{
      const started=now();
      const res=await (options.fetcher??fetch)(TOKEN_ENDPOINT,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded","Accept":"application/json"},body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
      if(!res.ok){await res.body?.cancel();fail(res.status===429?"AUTH_RATE_LIMITED":res.status===400||res.status===401||res.status===403?"AUTH_DENIED":"AUTH_UNAVAILABLE");}
      if(!res.body)fail("AUTH_INVALID_RESPONSE");
      const reader=res.body.getReader(), chunks:Uint8Array[]=[];let total=0;
      try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>16384){await reader.cancel();fail("AUTH_INVALID_RESPONSE");}chunks.push(value);}}finally{reader.releaseLock();}
      const parsed=reply.safeParse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      if(!parsed.success)fail("AUTH_INVALID_RESPONSE");
      const value=parsed.data;
      if(value.scope!==undefined&&value.scope.trim()!==SHEETS_SCOPE)fail("AUTH_SCOPE_MISMATCH");
      const expiresAt=started+value.expires_in*1000;
      if(now()+60000>=expiresAt||now()<started)fail("AUTH_CLOCK_INVALID");
      cached={token:value.access_token,expiresAt};
      return cached.token;
    }catch(e){if(e instanceof CrmReadError)throw e;fail("AUTH_UNAVAILABLE");}
  }
  return async()=>{
    const time=now();
    if(cached&&time>=cached.expiresAt-3600000&&time+60000<cached.expiresAt)return cached.token;
    if(!pending){
      cached=undefined;
      pending=exchange().finally(()=>{pending=undefined;});
    }
    return pending;
  };
}
