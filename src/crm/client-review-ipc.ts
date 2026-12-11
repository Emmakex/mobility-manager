// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Private IPC candidate. No production listener, resolver or write access.
// The worker must independently resolve an authenticated web session;
// an opaque session handle is not proof of owner authority by itself.
import {createServer} from "node:http";
import {z} from "zod";
import {parseClientReviewView} from "./client-review-view.ts";
import type {WebPrincipal} from "../auth/web-access.ts";
import type {ClientReviewController} from "./client-review-controller.ts";
const session=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const input=z.discriminatedUnion("action",[
 z.object({action:z.literal("begin"),session}).strict(),
 z.object({action:z.literal("submit"),session,form:z.string().min(1).max(4096)}).strict()
]);
const MAX=32768,MAX_INPUT=32768;
type Options={
 controller:Pick<ClientReviewController,"begin"|"submit">;
 resolveOwner:(session:string)=>Promise<WebPrincipal|null>;
 now?:()=>number;
};
export function createClientReviewWorker(o:Options){
 let busy=false;
 const now=o.now??Date.now;
 const server=createServer({requestTimeout:10000,maxHeaderSize:4096},(req,res)=>{
  const send=(status:number,value:unknown)=>{
   if(res.destroyed||res.writableEnded)return;
   const body=JSON.stringify(value);
   if(Buffer.byteLength(body)>MAX)throw Error("REVIEW_IPC_LIMIT");
   res.writeHead(status,{"content-type":"application/json","cache-control":"no-store",connection:"close"});
   res.end(body);
  };
  if(req.socket.remoteAddress!==undefined||req.method!=="POST"||req.url!=="/client-review"||
    req.headers.host!=="mobility-client-review"||req.headers["content-type"]!=="application/json"||
    req.headers.authorization!==undefined||req.headers.cookie!==undefined||req.headers["transfer-encoding"]!==undefined){
   send(404,{error:"NOT_FOUND"});return;
  }
  const length=req.headers["content-length"];
  if(typeof length!=="string"||!/^[0-9]+$/.test(length)||Number(length)<1||Number(length)>MAX_INPUT){send(400,{error:"INVALID_REQUEST"});return;}
  if(busy){send(503,{error:"BUSY"});return;}
  busy=true;
  const timer=setTimeout(()=>req.destroy(),10000);
  void(async()=>{
   try{
    let n=0;const chunks:Buffer[]=[];
    for await(const chunk of req){const b=Buffer.from(chunk);n+=b.length;if(n>MAX_INPUT)throw Error();chunks.push(b);}
    clearTimeout(timer);
    if(n!==Number(length))throw Error();
    const v=input.parse(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks))));
    const owner=async()=>{
     const p=await o.resolveOwner(v.session);
     return p&&p.role==="owner"&&p.workspaceId==="mobility-owner"&&p.expiresAt>now()?p:null;
    };
    const first=await owner();
    if(!first){send(403,{error:"OWNER_REQUIRED"});return;}
    const sameOwner=async()=>{const p=await owner();return p?.subject===first.subject?p:null;};
    const result=v.action==="begin"?{csrf:o.controller.begin(first,v.session)}:parseClientReviewView(await o.controller.submit(v.form,v.session,sameOwner));
    if(!await sameOwner()){send(403,{error:"OWNER_REQUIRED"});return;}
    send(200,result);
   }catch{send(400,{error:"REVIEW_UNAVAILABLE"});}
   finally{clearTimeout(timer);busy=false;}
  })();
 });
 server.headersTimeout=5000;
 return server;
}
