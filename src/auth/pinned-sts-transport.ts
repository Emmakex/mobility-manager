// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Fixed STS-only TLS transport. DNS resolution is performed by the operator
// wrapper before the dynamic-UID unit starts; no general DNS or proxy needed.
import {request} from "node:https";
import {checkServerIdentity} from "node:tls";
import {isIP} from "node:net";
const HOST="sts.googleapis.com";
const URL="https://"+HOST+"/v1/token";
export function pinnedStsFetch(ip:string):typeof fetch{
 if(isIP(ip)!==4)throw Error("STS_IP_INVALID");
 return async(input,init)=>{
  if(input!==URL||init?.method!=="POST"||init.redirect!=="error"||typeof init.body!=="string"||Buffer.byteLength(init.body)>32768)throw Error("STS_REQUEST_INVALID");
  const body=init.body;
  return new Promise<Response>((resolve,reject)=>{
   const req=request({hostname:ip,port:443,servername:HOST,checkServerIdentity:(_host,cert)=>checkServerIdentity(HOST,cert),
    rejectUnauthorized:true,path:"/v1/token",method:"POST",agent:false,signal:init.signal??AbortSignal.timeout(15000),
    headers:{Host:HOST,"Content-Type":"application/json","Content-Length":Buffer.byteLength(body),Accept:"application/json"}},res=>{
    const code=res.statusCode??0;
    if(code!==200){res.destroy();reject(Error("STS_HTTP_DENIED_OR_FAILED"));return;}
    const chunks:Buffer[]=[];let size=0;
    res.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>16384){res.destroy();reject(Error("STS_RESPONSE_TOO_LARGE"));}else chunks.push(chunk);});
    res.on("error",()=>reject(Error("STS_RESPONSE_FAILED")));
    res.on("aborted",()=>reject(Error("STS_RESPONSE_FAILED")));
    res.on("end",()=>{try{resolve(new Response(Buffer.concat(chunks).toString("utf8"),{status:200}));}catch{reject(Error("STS_RESPONSE_FAILED"));}});
   });
   req.on("error",()=>reject(Error("STS_TRANSPORT_FAILED")));req.end(body);
  });
 };
}
