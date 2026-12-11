// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Internal candidate. Session authority remains in the trusted web process.
// Socket access must be restricted by deployment; not an independent proof
// against a compromised session authority. No browser or MCP route.
import {createServer,request} from "node:http";
import {z} from "zod";
import type {WebSessions} from "./web-sessions.ts";
import type {WebAccessPolicy,WebPrincipal} from "./web-access.ts";
export const OWNER_SESSION_SOCKET="/run/mobility-owner-session.sock";
const opaque=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const input=z.object({session:opaque}).strict();
const principal=z.object({subject:z.string().uuid(),workspaceId:z.literal("mobility-owner"),role:z.literal("owner"),expiresAt:z.number().int().positive()}).strict();
const reply=z.object({owner:principal.nullable()}).strict();
const MAX=1024,HOST="mobility-owner-session",PATH="/owner";
export function createOwnerSessionAuthority(o:{sessions:WebSessions;policy:WebAccessPolicy;now?:()=>number}){
 const now=o.now??Date.now;
 let active=0;
 const server=createServer({requestTimeout:5000,maxHeaderSize:4096},(req,res)=>{
  const send=(status:number,body:unknown)=>{
   if(res.destroyed||res.writableEnded)return;
   res.writeHead(status,{"content-type":"application/json","cache-control":"no-store",connection:"close"});
   res.end(JSON.stringify(body));
  };
  if(req.socket.remoteAddress!==undefined||req.method!=="POST"||req.url!==PATH||req.headers.host!==HOST||
   req.headers["content-type"]!=="application/json"||req.headers.authorization!==undefined||req.headers.cookie!==undefined||req.headers["transfer-encoding"]!==undefined){
   send(404,{owner:null});return;
  }
  const length=req.headers["content-length"];
  if(typeof length!=="string"||!/^[0-9]{1,4}$/.test(length)||Number(length)<1||Number(length)>MAX){send(400,{owner:null});return;}
  if(active>=4){send(503,{owner:null});return;}
  active++;
  const timer=setTimeout(()=>req.destroy(),5000);
  void(async()=>{
   try{
    let size=0;const chunks:Buffer[]=[];
    for await(const chunk of req){const b=Buffer.from(chunk);size+=b.length;if(size>MAX)throw Error();chunks.push(b);}
    clearTimeout(timer);
    if(size!==Number(length))throw Error();
    const {session}=input.parse(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks))));
    const p=await o.sessions.principal(session);
    const t=now();
    if(!p||p.role!=="owner"||!o.policy.permits(p,"clients",t)||p.expiresAt<=t){send(200,{owner:null});return;}
    send(200,{owner:principal.parse(p)});
   }catch{send(400,{owner:null});}
   finally{clearTimeout(timer);active--;}
  })();
 });
 server.headersTimeout=5000;
 return server;
}
// Expected owner is provisioned by the trusted worker, never the request.
export function createOwnerSessionResolver(o:{ownerSubject:string;socketPath?:string;now?:()=>number}){
 const expected=z.string().uuid().parse(o.ownerSubject),socketPath=o.socketPath??OWNER_SESSION_SOCKET,now=o.now??Date.now;
 if(!socketPath.startsWith("/")||socketPath.includes("\0"))throw Error("OWNER_SOCKET_INVALID");
 return async(session:string):Promise<WebPrincipal|null>=>{
  try{
   const body=JSON.stringify(input.parse({session}));
   const raw=await new Promise<unknown>((resolve,reject)=>{
    const req=request({socketPath,path:PATH,method:"POST",headers:{host:HOST,"content-type":"application/json","content-length":Buffer.byteLength(body),connection:"close"}},res=>{
     if(res.statusCode!==200||res.headers["content-type"]!=="application/json"){res.destroy();reject(Error());return;}
     const chunks:Buffer[]=[];let size=0;
     res.on("data",(c:Buffer)=>{size+=c.length;if(size>MAX){res.destroy();reject(Error());return;}chunks.push(c);});
     res.on("error",reject);res.on("aborted",()=>reject(Error()));
     res.on("end",()=>{try{resolve(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks))));}catch(e){reject(e);}});
    });
    const timer=setTimeout(()=>req.destroy(Error()),15000);
    req.once("close",()=>clearTimeout(timer));req.once("error",reject);req.end(body);
   });
   const {owner}=reply.parse(raw),t=now();
   return owner&&owner.subject===expected&&owner.expiresAt>t&&owner.expiresAt<=t+900000?owner:null;
  }catch{return null;}
 };
}
