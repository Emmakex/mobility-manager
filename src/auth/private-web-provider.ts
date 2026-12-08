// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Fixed private Keycloak web provider. Separate confidential client; no MCP or workload credentials.
import {request} from "node:https";
import {X509Certificate} from "node:crypto";
import {z} from "zod";
import {WEB_CLIENT,WEB_CALLBACK} from "./web-access.ts";
const MAX=65536;
const token=z.string().min(1).max(16384).regex(/^[A-Za-z0-9._~+\/-]+=*$/);
const response=z.object({access_token:token,token_type:z.literal("Bearer"),expires_in:z.number().int().positive(),refresh_token:token.optional()}).passthrough();
type Endpoint="token"|"token/introspect";
type Call={endpoint:Endpoint;body:string;authorization:string;ca:string};
type Send=(call:Call)=>Promise<unknown>;
function localSend(input:Call):Promise<unknown>{
 return new Promise((resolve,reject)=>{
  const fail=()=>reject(Error("WEB_PROVIDER_UNAVAILABLE"));
  const req=request({hostname:"127.0.0.1",port:18446,path:"/realms/mobility-connection/protocol/openid-connect/"+input.endpoint,method:"POST",ca:input.ca,rejectUnauthorized:true,agent:false,signal:AbortSignal.timeout(3000),headers:{authorization:input.authorization,accept:"application/json","content-type":"application/x-www-form-urlencoded","content-length":Buffer.byteLength(input.body)}},res=>{
   if(res.statusCode!==200||!/^application\/json(?:\s*;|$)/i.test(res.headers["content-type"]??"")||Number(res.headers["content-length"]??0)>MAX){res.destroy();fail();return;}
   const chunks:Buffer[]=[];let size=0;
   res.on("data",(c:Buffer)=>{size+=c.length;if(size>MAX){res.destroy();fail();}else chunks.push(c);});
   res.on("error",fail);res.on("aborted",fail);
   res.on("end",()=>{try{resolve(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks))));}catch{fail();}});
  });req.on("error",fail);req.end(input.body);
 });
}
export function createPrivateWebProvider(config:{clientSecret:string;loadCa:()=>Promise<string>},send:Send=localSend,now=Date.now){
 if(!/^[a-f0-9]{64}$/.test(config.clientSecret))throw Error("INVALID_WEB_PROVIDER");
 const authorization="Basic "+Buffer.from(WEB_CLIENT+":"+config.clientSecret,"utf8").toString("base64");
 async function call(endpoint:Endpoint,params:Record<string,string>){
  try{
   const ca=await config.loadCa();
   if(ca.length>32768||!/^-----BEGIN CERTIFICATE-----\r?\n[\s\S]+?\r?\n-----END CERTIFICATE-----\s*$/.test(ca)||(ca.match(/-----BEGIN /g)??[]).length!==1)throw Error();
   const cert=new X509Certificate(ca),time=now();
   if(cert.checkIP("127.0.0.1")!=="127.0.0.1"||!cert.verify(cert.publicKey)||!Number.isFinite(time)||Date.parse(cert.validFrom)>time||Date.parse(cert.validTo)<=time)throw Error();
   return await send({endpoint,body:new URLSearchParams(params).toString(),authorization,ca});
  }catch{throw Error("WEB_PROVIDER_UNAVAILABLE");}
 }
 async function exchange(code:string,verifier:string){
   if(!/^[A-Za-z0-9._~-]{1,2048}$/.test(code)||!/^[A-Za-z0-9_-]{43}$/.test(verifier))throw Error("INVALID_WEB_EXCHANGE");
   const v=response.parse(await call("token",{grant_type:"authorization_code",code,code_verifier:verifier,redirect_uri:WEB_CALLBACK}));
   return {accessToken:v.access_token,refreshToken:v.refresh_token};
 }
 async function refresh(refreshToken:string){
   const v=response.parse(await call("token",{grant_type:"refresh_token",refresh_token:token.parse(refreshToken)}));
   return {accessToken:v.access_token,refreshToken:v.refresh_token};
 }
 async function introspect(accessToken:string){
   const v=await call("token/introspect",{token:token.parse(accessToken),token_type_hint:"access_token"});
   return z.object({active:z.boolean()}).passthrough().parse(v);
 }
 return {exchange,refresh,introspect};
}
