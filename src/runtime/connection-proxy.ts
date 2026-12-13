// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Private loopback proxy candidate. No credential storage, no public bind.
import {fstatSync} from "node:fs";
import {createServer,request as httpRequest,type IncomingMessage,type IncomingHttpHeaders,type ServerResponse} from "node:http";
import {request as httpsRequest} from "node:https";
import {X509Certificate} from "node:crypto";
import {checkServerIdentity} from "node:tls";
import {origin,selectRoute,validCallback,validOAuthForm,authorizationMetadata,type Route} from "./connection-routing.ts";
const HOST=new URL(origin).host,MAX_BODY=65536,MAX_RESPONSE=4*1024*1024;
type Config=Readonly<{callback:string;loadCa:()=>Promise<string>;web?:boolean;clientReview?:boolean;staffEnrollment?:boolean}>;
type Forward=Readonly<{route:Route;method:string;headers:IncomingHttpHeaders;body:Buffer;ca?:string}>;
type Dispatch=(input:Forward,res:ServerResponse)=>Promise<void>;
function reply(res:ServerResponse,status:number,error:string){
  if(res.destroyed||res.headersSent){res.destroy();return;}
  res.writeHead(status,{"content-type":"application/json","cache-control":"no-store"});res.end(JSON.stringify({error}));
}
function copy(headers:IncomingHttpHeaders,names:readonly string[]){
  const out:IncomingHttpHeaders={};
  for(const name of names)if(headers[name]!==undefined)out[name]=headers[name];
  return out;
}
export function trustedCa(ca:string,now=Date.now()){
  if(ca.length>32768||!/^-----BEGIN CERTIFICATE-----\r?\n[\s\S]+?\r?\n-----END CERTIFICATE-----\s*$/.test(ca)||(ca.match(/-----BEGIN /g)??[]).length!==1)throw Error("INVALID_CA");
  const cert=new X509Certificate(ca);
  if(cert.checkIP("127.0.0.1")!=="127.0.0.1"||!cert.verify(cert.publicKey)||!Number.isFinite(now)||Date.parse(cert.validFrom)>now||Date.parse(cert.validTo)<=now)throw Error("INVALID_CA");
  return ca;
}
// HTTP Host is the public OAuth origin; TLS authenticates the fixed private IP.
export function privateIssuerTls(ca:string){
  return {ca:trustedCa(ca),rejectUnauthorized:true as const,servername:"",
    checkServerIdentity:(_host:string,cert:Parameters<typeof checkServerIdentity>[1])=>checkServerIdentity("127.0.0.1",cert)};
}
// Preserve same-origin only on authenticated app documents, never OAuth callbacks or redirects.
export function webReferrerPolicy(path:string,method:string,status:number,upstream:unknown){
  return (method==="GET"||(method==="POST"&&(path==="/app/clients"||path==="/app/users")))&&(status===200||status===403)&&/^\/app(?:\/(dashboard|clients|opportunities|inventory|finance|users))?$/.test(path)&&upstream==="same-origin"?"same-origin":"no-referrer";
}
function forward(input:Forward,res:ServerResponse,webSocket?:string):Promise<void>{
  return new Promise((resolve,reject)=>{
    const callback=(up:IncomingMessage)=>{
      const h=copy(up.headers,["content-type","content-length","content-encoding","location","set-cookie","www-authenticate","allow","content-security-policy","x-frame-options","x-content-type-options","referrer-policy","mcp-protocol-version","mcp-session-id","etag","last-modified"]);
      if(input.route.target==="mcp")delete h["set-cookie"];
      if(input.route.target==="web"){
        h["cache-control"]="no-store";h["referrer-policy"]=webReferrerPolicy(input.route.path,input.method,up.statusCode??502,h["referrer-policy"]);
        h["x-frame-options"]="DENY";h["x-content-type-options"]="nosniff";
      }
      h["cache-control"]="no-store";
      if(Number(h["content-length"]??0)>MAX_RESPONSE){up.destroy();reject(Error("RESPONSE_LIMIT"));return;}
      res.writeHead(up.statusCode??502,h);
      let count=0;
      up.on("data",chunk=>{count+=chunk.length;if(count>MAX_RESPONSE){up.destroy();res.destroy();}});
      up.on("error",reject);up.on("aborted",()=>reject(Error("RESPONSE_ABORTED")));up.on("end",resolve);
      up.pipe(res);
    };
    const opts={hostname:"127.0.0.1",method:input.method,path:input.route.path,headers:input.headers,agent:false as const,signal:AbortSignal.timeout(input.route.target==="web"&&(input.route.path==="/app/clients"||input.route.path==="/app/users")&&input.method==="POST"?180000:15000)};
    const req=input.route.target==="mcp"?httpRequest({...opts,port:18083},callback):input.route.target==="web"?httpRequest(webSocket?{...opts,socketPath:webSocket}:{...opts,port:18087},callback):httpsRequest({...opts,port:18446,...privateIssuerTls(input.ca??"")},callback);
    req.on("error",reject);
    res.once("close",()=>{req.destroy();resolve();});
    req.end(input.body);
  });
}
async function readBody(req:IncomingMessage){
  const chunks:Buffer[]=[];let size=0;
  for await(const part of req){const b=Buffer.from(part);size+=b.length;if(size>MAX_BODY)throw Error("BODY_LIMIT");chunks.push(b);}
  return Buffer.concat(chunks);
}
async function startPrivateProxy(config:Config,dispatch:Dispatch,listen:0|18086|Readonly<{fd:3}|{path:string}>){
  if(!validCallback(config.callback))throw Error("INVALID_CALLBACK");
  const inherited=typeof listen!=="number"&&"fd" in listen;
  if(inherited&&!fstatSync(3).isSocket())throw Error("INVALID_SOCKET_FD");
  const callback=config.callback;
  let active=0;
  const server=createServer({requestTimeout:10000,maxHeaderSize:16384},(req,res)=>{
    if((typeof listen==="number"?req.socket.remoteAddress!=="127.0.0.1":req.socket.remoteAddress!==undefined)||req.headers.host!==HOST){reply(res,403,"forbidden");return;}
    if(active>=16){reply(res,503,"busy");return;}
    active++;res.once("close",()=>active--);
    void (async()=>{
      for(const field of ["host","authorization","content-type","origin"]){
        if(req.rawHeaders.filter((v,i)=>i%2===0&&v.toLowerCase()===field).length>1){reply(res,400,"invalid_request");return;}
      }
      const route=selectRoute(req.method??"",req.url??"",callback,config.web===true,config.clientReview===true,config.staffEnrollment===true);
      if(!route){reply(res,404,"not_found");return;}
      const method=req.method!;
      if(Number(req.headers["content-length"]??0)>MAX_BODY){reply(res,413,"body_limit");return;}
      let body:Buffer;
      try{body=await readBody(req);}catch{reply(res,413,"body_limit");return;}
      if(method!=="POST"&&body.length){reply(res,400,"invalid_request");return;}
      if(route.target==="metadata"){
        res.writeHead(200,{"content-type":"application/json","cache-control":"no-store"});res.end(JSON.stringify(authorizationMetadata()));return;
      }
      if(route.kind){
        if(!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(req.headers["content-type"]??"")){reply(res,415,"invalid_request");return;}
        if(route.kind!=="login"&&!validOAuthForm(route.kind,new TextDecoder("utf-8",{fatal:true}).decode(body),callback,req.headers.authorization)){reply(res,400,"invalid_request");return;}
      }
      const mcp=route.target==="mcp",web=route.target==="web";
      const reviewPost=web&&method==="POST"&&((config.clientReview===true&&route.path==="/app/clients")||(config.staffEnrollment===true&&route.path==="/app/users"));
      if(reviewPost&&(req.headers.origin!==origin||req.headers["content-type"]!=="application/x-www-form-urlencoded"||req.headers["transfer-encoding"]!==undefined||body.length<1||body.length>4096)){reply(res,403,"forbidden");return;}
      if(web&&(req.headers.authorization!==undefined||(!reviewPost&&body.length!==0))){reply(res,403,"forbidden");return;}
      const names=mcp?["accept","authorization","content-type","origin","mcp-protocol-version","mcp-session-id","last-event-id"]:
        route.kind==="token"||route.kind==="revoke"?["accept","authorization","content-type"]:
          ["accept","accept-language","content-type","cookie","origin","referer","user-agent"];
      const headers=copy(req.headers,names);
      // Browser app cookies must never reach the identity issuer or MCP.
      if(typeof headers.cookie==="string"){
        const parts=headers.cookie.split(";").map(v=>v.trim()).filter(Boolean);
        const appCookie=(v:string)=>/^__Host-mobility-(login|session)=/.test(v);
        const filtered=parts.filter(v=>web?appCookie(v):!appCookie(v));
        if(filtered.length)headers.cookie=filtered.join("; ");else delete headers.cookie;
      }
      headers.host=HOST;
      if(method==="POST")headers["content-length"]=String(body.length);
      const ca=mcp||web?undefined:trustedCa(await config.loadCa());
      try{await dispatch({route,method,headers,body,ca},res);}catch{reply(res,502,"upstream_unavailable");}
    })().catch(()=>reply(res,400,"invalid_request"));
  });
  server.headersTimeout=5000;
  // Fixed candidate port or ephemeral lab, always bound to host loopback.
  await new Promise<void>((ok,fail)=>{server.once("error",fail);const ready=()=>{server.off("error",fail);ok();};if(typeof listen==="number")server.listen(listen,"127.0.0.1",ready);else server.listen(listen,ready);});
  const address=server.address();if(inherited?(address!==null&&typeof address!=="string"):(!address||(typeof listen==="number"?typeof address==="string":typeof address!=="string"))){server.close();throw Error("BIND_FAILED");}
  return {port:!address||typeof address==="string"?0:address.port,close:async()=>{const closing=new Promise<void>((ok,fail)=>server.close(e=>e?fail(e):ok()));server.closeAllConnections();await closing;}};
}

export function startConnectionProxy(config:Config,dispatch:Dispatch=forward){
  return startPrivateProxy(config,dispatch,0);
}
// No caller-selected upstream, address, dispatch or production port.
export function startPrivateConnectionProxy(config:Config){
  return startPrivateProxy(config,forward,18086);
}

// Fixed paths, no TCP fallback in the hardened production transport.
export const PRIVATE_WEB_SOCKET="/run/mobility-private-web.sock";
export const PRIVATE_PROXY_SOCKET="/run/mobility-connection-proxy.sock";
export function startActivatedConnectionProxy(config:Config){
  if(config.web!==true)throw Error("WEB_PROFILE_REQUIRED");
  return startPrivateProxy(config,(input,res)=>forward(input,res,PRIVATE_WEB_SOCKET),{fd:3});
}
// Isolated test sockets only; never used by the production entrypoint.
export function startSocketProxyLab(config:Config,proxyPath:string,webPath:string){
  if(config.web!==true)throw Error("WEB_PROFILE_REQUIRED");
  return startPrivateProxy(config,(input,res)=>forward(input,res,webPath),{path:proxyPath});
}
