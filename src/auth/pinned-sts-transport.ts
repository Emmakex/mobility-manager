// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Fixed STS/IAM probe TLS transport. DNS resolution is performed by the operator
// wrapper before the dynamic-UID unit starts; no general DNS or proxy needed.
import {request} from "node:https";
import {checkServerIdentity} from "node:tls";
import {isIP} from "node:net";
const HOST="sts.googleapis.com";
const URL="https://"+HOST+"/v1/token";
const IAM_HOST="iamcredentials.googleapis.com";
const IAM_PATH="/v1/projects/-/serviceAccounts/"+encodeURIComponent("mobility-crm-writer@kairoseth-mobility-manager.iam.gserviceaccount.com")+":generateAccessToken";
const IAM_URL="https://"+IAM_HOST+IAM_PATH;
// Error bodies are processed only in memory and never returned or printed.
const OAUTH_ERRORS=["invalid_request","invalid_grant","invalid_target","invalid_scope","invalid_client","unauthorized_client","unsupported_grant_type","unsupported_token_type","access_denied","server_error","temporarily_unavailable"];
export function stsOAuth400Code(body:string):string{
 const base="STS_HTTP_400_JSON";
 if(Buffer.byteLength(body)>8192)return base;
 try{
  const p=JSON.parse(body);
  if(!p||typeof p!=="object"||Array.isArray(p)||typeof p.error!=="string"||!OAUTH_ERRORS.includes(p.error))return base;
  const reason=typeof p.error_description==="string"?p.error_description:"";
  const category=/^The given credential is rejected by the attribute condition\.?$/i.test(reason)?"ATTRIBUTE_CONDITION":"UNSPECIFIED";
  return base+"_"+p.error.toUpperCase()+"_"+category;
 }catch{return base;}
}
function pinnedPost(ip:string,host:string,path:string,url:string,iam:boolean):typeof fetch{
 if(isIP(ip)!==4)throw Error("STS_IP_INVALID");
 return async(input,init)=>{
  if(input!==url||init?.method!=="POST"||init.redirect!=="error"||typeof init.body!=="string"||Buffer.byteLength(init.body)>32768)throw Error("STS_REQUEST_INVALID");
  const body=init.body;
  const headers=new Headers(init.headers);
  const auth=headers.get("authorization");
  if(iam){
   if(!auth||!/^Bearer [A-Za-z0-9._~+\/-]{20,8192}={0,2}$/.test(auth))throw Error("IAM_REQUEST_INVALID");
   const payload=JSON.parse(body);
   if(Object.keys(payload).sort().join(",")!=="lifetime,scope"||payload.lifetime!=="300s"||!Array.isArray(payload.scope)||payload.scope.length!==1||payload.scope[0]!=="https://www.googleapis.com/auth/userinfo.email")throw Error("IAM_SCOPE_INVALID");
  }else if(auth!==null)throw Error("STS_REQUEST_INVALID");
  return new Promise<Response>((resolve,reject)=>{
   const req=request({hostname:ip,port:443,servername:host,checkServerIdentity:(_host,cert)=>checkServerIdentity(host,cert),
    rejectUnauthorized:true,path,method:"POST",agent:false,signal:init.signal??AbortSignal.timeout(15000),
    headers:{Host:host,...(iam?{Authorization:auth!}:{}),"Content-Type":"application/json","Content-Length":Buffer.byteLength(body),Accept:"application/json"}},res=>{
    const code=res.statusCode??0;
    // Only the specific observed 400 JSON case needs an OAuth classification.
    // No raw body is surfaced; incomplete/oversize responses retain status only.
    if(!iam&&code===400&&String(res.headers["content-type"]??"").toLowerCase().startsWith("application/json")){
     const chunks:Buffer[]=[];let size=0;
     const fail=()=>reject(Error("STS_HTTP_400_JSON"));
     res.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>8192){res.destroy();fail();}else chunks.push(chunk);});
     res.on("error",fail);res.on("aborted",fail);
     res.on("end",()=>reject(Error(stsOAuth400Code(Buffer.concat(chunks).toString("utf8")))));
     return;
    }
    if(code!==200){res.destroy();reject(Error(iam?([400,401,403,404,408,409,429,500,502,503,504].includes(code)?"IAM_HTTP_"+code:"IAM_HTTP_OTHER"):"STS_HTTP_"+([400,401,403,404,408,409,429,500,502,503,504].includes(code)?code:"OTHER")+"_"+(String(res.headers["content-type"]??"").toLowerCase().startsWith("application/json")?"JSON":String(res.headers["content-type"]??"").toLowerCase().startsWith("text/html")?"HTML":"OTHER")));return;}
    const chunks:Buffer[]=[];let size=0;
    res.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>16384){res.destroy();reject(Error(iam?"IAM_RESPONSE_TOO_LARGE":"STS_RESPONSE_TOO_LARGE"));}else chunks.push(chunk);});
    res.on("error",()=>reject(Error(iam?"IAM_RESPONSE_FAILED":"STS_RESPONSE_FAILED")));
    res.on("aborted",()=>reject(Error(iam?"IAM_RESPONSE_FAILED":"STS_RESPONSE_FAILED")));
    res.on("end",()=>{try{resolve(new Response(Buffer.concat(chunks).toString("utf8"),{status:200}));}catch{reject(Error(iam?"IAM_RESPONSE_FAILED":"STS_RESPONSE_FAILED"));}});
   });
   req.on("error",()=>reject(Error(iam?"IAM_TRANSPORT_FAILED":"STS_TRANSPORT_FAILED")));req.end(body);
  });
 };
}

export function pinnedStsFetch(ip:string):typeof fetch{return pinnedPost(ip,HOST,"/v1/token",URL,false);}
// Allow exactly the existing STS endpoint and the fixed account IAM endpoint.
export function pinnedWriterProbeFetch(stsIp:string,iamIp:string):typeof fetch{
 const sts=pinnedStsFetch(stsIp),iam=pinnedPost(iamIp,IAM_HOST,IAM_PATH,IAM_URL,true);
 let stage=0;
 return async(input,init)=>{
  if(stage===0&&input===URL){stage=1;return sts(input,init);}
  if(stage===1&&input===IAM_URL){stage=2;return iam(input,init);}
  throw Error("WRITER_PROBE_REQUEST_ORDER_INVALID");
 };
}
