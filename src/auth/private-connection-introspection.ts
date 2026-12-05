// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Fixed private issuer endpoint, fresh explicit trust, no redirects or ambient trust.
import {request} from "node:https";
import {X509Certificate} from "node:crypto";
const RESOURCE="https://mobility.kairoseth.com/mcp";
const FIXTURE="https://mobility.example.test/mcp";
const MAX_BYTES=32768;
type Config=Readonly<{clientId:string;clientSecret:string;loadCa:()=>Promise<string>;fixture?:boolean}>;
type LocalRequest=Readonly<{body:string;authorization:string;ca:string}>;
type Send=(input:LocalRequest)=>Promise<unknown>;
function unavailable():never{throw Error("INTROSPECTION_UNAVAILABLE");}
function encode(value:string){return new URLSearchParams({v:value}).toString().slice(2);}
function localSend(input:LocalRequest):Promise<unknown>{
  return new Promise((resolve,reject)=>{
    const fail=()=>reject(Error("INTROSPECTION_UNAVAILABLE"));
    const req=request({
      hostname:"127.0.0.1",port:18446,path:"/realms/mobility-connection/protocol/openid-connect/token/introspect",
      method:"POST",ca:input.ca,rejectUnauthorized:true,agent:false,signal:AbortSignal.timeout(3000),
      headers:{authorization:input.authorization,accept:"application/json","content-type":"application/x-www-form-urlencoded","content-length":Buffer.byteLength(input.body)}
    },res=>{
      if(res.statusCode!==200||!/^application\/json(?:\s*;|$)/i.test(res.headers["content-type"]??"")||
        Number(res.headers["content-length"]??0)>MAX_BYTES){res.destroy();fail();return;}
      const chunks:Buffer[]=[];let size=0;
      res.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>MAX_BYTES){res.destroy();fail();}else chunks.push(chunk);});
      res.on("error",fail);res.on("aborted",fail);
      res.on("end",()=>{try{resolve(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks))));}catch{fail();}});
    });
    req.on("error",fail);req.end(input.body);
  });
}
export function createPrivateConnectionIntrospector(config:Config,send:Send=localSend,now:()=>number=Date.now){
  const expected=config.fixture===true?FIXTURE:RESOURCE;
  if(config.clientId!==expected||!/^[a-f0-9]{64}$/.test(config.clientSecret))throw Error("INVALID_INTROSPECTION_CONFIG");
  const authorization="Basic "+Buffer.from(encode(config.clientId)+":"+encode(config.clientSecret),"utf8").toString("base64");
  return async(token:string):Promise<unknown>=>{
    if(typeof token!=="string"||!token||token.length>16384||!/^[A-Za-z0-9._~+\/-]+=*$/.test(token))return unavailable();
    try{
      // The eventual service reads a root-managed, public-only trust file on each call.
      // No stale certificate fallback: invalid or unavailable current trust denies access.
      const ca=await config.loadCa();
      if(ca.length>MAX_BYTES||!/^-----BEGIN CERTIFICATE-----\r?\n[\s\S]+?\r?\n-----END CERTIFICATE-----\s*$/.test(ca)||
        (ca.match(/-----BEGIN /g)??[]).length!==1)return unavailable();
      const cert=new X509Certificate(ca),time=now();
      if(cert.checkIP("127.0.0.1")!=="127.0.0.1"||!cert.verify(cert.publicKey)||
        !Number.isFinite(time)||Date.parse(cert.validFrom)>time||Date.parse(cert.validTo)<=time)return unavailable();
      const result=await send({ca,authorization,body:new URLSearchParams({token,token_type_hint:"access_token"}).toString()});
      if(!result||typeof result!=="object"||Array.isArray(result)||typeof (result as Record<string,unknown>).active!=="boolean")return unavailable();
      return result;
    }catch{return unavailable();}
  };
}
