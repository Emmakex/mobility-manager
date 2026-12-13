// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Fixed delegated Keycloak token supplier; no ambient credentials or master admin.
import {request} from "node:https";
import {X509Certificate} from "node:crypto";
import {z} from "zod";
import {WEB_ORIGIN,WEB_ISSUER} from "./web-access.ts";
export const STAFF_CLIENT="mobility-staff-enroller";
export const STAFF_AUDIENCE=WEB_ORIGIN+"/admin/realms/mobility-connection";
const PATH="/realms/mobility-connection/protocol/openid-connect/token",MAX=65536;
const jwt=z.string().max(16384).regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
const response=z.object({access_token:jwt,token_type:z.literal("Bearer"),expires_in:z.number().int().min(30).max(900)}).passthrough();
export const staffRuntimeConfig=z.object({
 ownerSubject:z.string().uuid(),groupId:z.string().uuid(),serviceSubject:z.string().uuid(),
 clientSecret:z.string().regex(/^[a-f0-9]{64}$/)
}).strict().refine(c=>new Set([c.ownerSubject,c.groupId,c.serviceSubject]).size===3);
type Call={body:string;authorization:string;ca:string};
type Send=(call:Call)=>Promise<unknown>;
function localSend(c:Call):Promise<unknown>{
 return new Promise((ok,fail)=>{
  const error=()=>fail(Error("STAFF_TOKEN_UNAVAILABLE"));
  const req=request({hostname:"127.0.0.1",port:18446,path:PATH,method:"POST",
   ca:c.ca,rejectUnauthorized:true,agent:false,signal:AbortSignal.timeout(3000),
   headers:{authorization:c.authorization,accept:"application/json","content-type":"application/x-www-form-urlencoded","content-length":Buffer.byteLength(c.body)}},res=>{
    if(res.statusCode!==200||!/^application\/json(?:\s*;|$)/i.test(res.headers["content-type"]??"")||Number(res.headers["content-length"]??0)>MAX){res.destroy();error();return;}
    let n=0;const chunks:Buffer[]=[];
    res.on("data",(v:Buffer)=>{n+=v.length;if(n>MAX){res.destroy();error();}else chunks.push(v);});
    res.on("error",error);res.on("aborted",error);
    res.on("end",()=>{try{ok(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks))));}catch{error();}});
   });
  req.on("error",error);req.end(c.body);
 });
}
// Diagnostic assertions on the token received directly over pinned TLS;
// not an independent JWT signature verifier or a substitute for provider FGAP.
export function validateStaffToken(value:unknown,subject:string,now=Date.now()){
 const v=response.parse(value);
 const c=z.object({iss:z.literal(WEB_ISSUER),azp:z.literal(STAFF_CLIENT),sub:z.literal(subject),
  aud:z.union([z.literal(STAFF_AUDIENCE),z.tuple([z.literal(STAFF_AUDIENCE)])]),
  scope:z.literal("kc-admin-api"),exp:z.number().int(),iat:z.number().int(),
  resource_access:z.record(z.string(),z.object({roles:z.array(z.string())}).passthrough()).optional()
 }).passthrough().parse(JSON.parse(Buffer.from(v.access_token.split(".")[1],"base64url").toString("utf8")));
 if(c.exp*1000<now+30000||c.exp*1000>now+900000||c.iat*1000>now+5000||c.exp-c.iat>900||Object.values(c.resource_access??{}).some(r=>r.roles.length>0))throw Error("STAFF_TOKEN_BOUNDARY");
 return v.access_token;
}
export function createStaffTokenSupplier(config:{clientSecret:string;serviceSubject:string;ca:string},send:Send=localSend,now=Date.now){
 if(!/^[a-f0-9]{64}$/.test(config.clientSecret))throw Error("STAFF_TOKEN_CONFIG");
 const subject=z.string().uuid().parse(config.serviceSubject),ca=config.ca;
 if(ca.length>32768||!/^-----BEGIN CERTIFICATE-----\r?\n[\s\S]+?\r?\n-----END CERTIFICATE-----\s*$/.test(ca)||(ca.match(/-----BEGIN /g)??[]).length!==1)throw Error("STAFF_TOKEN_TRUST");
 const cert=new X509Certificate(ca);
 if(cert.checkIP("127.0.0.1")!=="127.0.0.1"||!cert.verify(cert.publicKey)||Date.parse(cert.validFrom)>now()||Date.parse(cert.validTo)<=now())throw Error("STAFF_TOKEN_TRUST");
 const authorization="Basic "+Buffer.from(STAFF_CLIENT+":"+config.clientSecret,"utf8").toString("base64");
 return async()=>{
  try{return validateStaffToken(await send({ca,authorization,body:new URLSearchParams({grant_type:"client_credentials",scope:"kc-admin-api"}).toString()}),subject,now());}
  catch{throw Error("STAFF_TOKEN_UNAVAILABLE");}
 };
}
