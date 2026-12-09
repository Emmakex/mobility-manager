// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Writer-only candidate, deliberately not wired to the existing reader or production.
import {request} from "node:https";
import {createPublicKey,verify} from "node:crypto";
import {z} from "zod";
import {CrmReadError} from "../crm/reader.ts";

const ISSUER="https://mobility-issuer.kairoseth.com/realms/mobility-workload";
const AUD="mobility-google-wif-writer",CLIENT="mobility-writer-workload";
const keySchema=z.object({kty:z.literal("RSA"),use:z.literal("sig"),alg:z.literal("RS256"),kid:z.string().regex(/^[A-Za-z0-9_-]{1,256}$/),n:z.string().regex(/^[A-Za-z0-9_-]{1,1400}$/),e:z.string().regex(/^[A-Za-z0-9_-]{1,16}$/)}).strict();
const identitySchema=z.object({issuer:z.literal(ISSUER),audience:z.literal(AUD),clientId:z.literal(CLIENT),subject:z.string().uuid(),jwks:z.object({keys:z.array(keySchema).min(1).max(8)}).strict()}).strict();
const configSchema=z.object({clientId:z.literal(CLIENT),clientSecret:z.string().regex(/^[a-f0-9]{64}$/),issuer:z.literal(ISSUER),audience:z.literal(AUD)}).strict();
type Identity=z.infer<typeof identitySchema>;
type Issue=(secret:string,ca:string)=>Promise<unknown>;
function fail(code:string):never {throw new CrmReadError(code);}

// Fixed loopback endpoint, explicit private CA, no redirects and no arbitrary URL.
function issueLocal(secret:string,ca:string):Promise<unknown>{
  return new Promise((resolve,reject)=>{
    const data=new URLSearchParams({grant_type:"client_credentials",client_id:CLIENT,client_secret:secret}).toString();
    const req=request({hostname:"127.0.0.1",port:18446,path:"/realms/mobility-workload/protocol/openid-connect/token",method:"POST",
      ca,rejectUnauthorized:true,agent:false,signal:AbortSignal.timeout(15000),headers:{"Content-Type":"application/x-www-form-urlencoded","Content-Length":Buffer.byteLength(data),Accept:"application/json"}},res=>{
      if(res.statusCode!==200){res.destroy();reject(new CrmReadError(res.statusCode===400||res.statusCode===401||res.statusCode===403?"ISSUER_DENIED":"ISSUER_UNAVAILABLE"));return;}
      const chunks:Buffer[]=[];let size=0;
      res.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>32768){res.destroy();reject(new CrmReadError("ISSUER_INVALID_RESPONSE"));}else chunks.push(chunk);});
      res.on("error",()=>reject(new CrmReadError("ISSUER_UNAVAILABLE")));
      res.on("aborted",()=>reject(new CrmReadError("ISSUER_UNAVAILABLE")));
      res.on("end",()=>{try{resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));}catch{reject(new CrmReadError("ISSUER_INVALID_RESPONSE"));}});
    });
    req.on("error",()=>reject(new CrmReadError("ISSUER_UNAVAILABLE")));req.end(data);
  });
}
function verifyAssertion(token:string,identity:Identity,now:number){
  try{
    if(token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))fail("ISSUER_INVALID_ASSERTION");
    const [h,p,s]=token.split(".");
    const header=JSON.parse(Buffer.from(h,"base64url").toString("utf8"));
    const claims=JSON.parse(Buffer.from(p,"base64url").toString("utf8"));
    const keys=identity.jwks.keys.filter(k=>k.kid===header.kid);
    if(header.alg!=="RS256"||keys.length!==1)fail("ISSUER_INVALID_ASSERTION");
    const key=createPublicKey({key:keys[0],format:"jwk"});
    if(key.asymmetricKeyType!=="rsa"||(key.asymmetricKeyDetails?.modulusLength??0)<2048||
      !verify("RSA-SHA256",Buffer.from(h+"."+p),key,Buffer.from(s,"base64url")))fail("ISSUER_INVALID_ASSERTION");
    const aud=Array.isArray(claims.aud)?claims.aud:[claims.aud];
    if(claims.iss!==ISSUER||claims.azp!==CLIENT||claims.sub!==identity.subject||aud.length!==1||aud[0]!==AUD||
      !Number.isSafeInteger(claims.iat)||!Number.isSafeInteger(claims.exp)||claims.iat>now+5||claims.exp<=now+60||
      claims.exp-claims.iat>300||claims.exp<=claims.iat||
      (claims.nbf!==undefined&&(!Number.isSafeInteger(claims.nbf)||claims.nbf>now+5)))fail("ISSUER_INVALID_ASSERTION");
  }catch{fail("ISSUER_INVALID_ASSERTION");}
}
type Options={loadClient:()=>Promise<string>;loadIdentity:()=>Promise<string>;loadCa:()=>Promise<string>;issue?:Issue;now?:()=>number};
// Dedicated writer client configuration only; reader config and admin fields rejected.
// Returns only a fresh verified JWT in memory; no token file.
export function privateWriterIssuerSubject(options:Options):()=>Promise<string>{
  return async()=>{
    let config:z.infer<typeof configSchema>,identity:Identity,ca:string;
    try{
      config=configSchema.parse(JSON.parse(await options.loadClient()));
      identity=identitySchema.parse(JSON.parse(await options.loadIdentity()));
      ca=await options.loadCa();
      if(ca.length>32768||!ca.startsWith("-----BEGIN CERTIFICATE-----")||new Set(identity.jwks.keys.map(k=>k.kid)).size!==identity.jwks.keys.length)fail("ISSUER_INVALID_CONFIG");
    }catch{fail("ISSUER_INVALID_CONFIG");}
    try{
      const raw=await (options.issue??issueLocal)(config.clientSecret,ca);
      const parsed=z.object({access_token:z.string().max(16384),token_type:z.string().regex(/^Bearer$/i)}).safeParse(raw);
      if(!parsed.success)fail("ISSUER_INVALID_RESPONSE");
      verifyAssertion(parsed.data.access_token,identity,Math.floor((options.now??Date.now)()/1000));
      return parsed.data.access_token;
    }catch(e){if(e instanceof CrmReadError)throw e;fail("ISSUER_UNAVAILABLE");}
  };
}
