// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Private staff worker. No public listener or caller-supplied authority.
import {createServer} from "node:http";
import {z} from "zod";
import {parseStaffEnrollmentView,staffNonce} from "./staff-enrollment-view.ts";
import type {WebPrincipal} from "./web-access.ts";
import type {StaffEnrollmentController} from "./staff-enrollment.ts";
const session=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const input=z.discriminatedUnion("action",[
 z.object({action:z.literal("begin"),session}).strict(),
 z.object({action:z.literal("submit"),session,form:z.string().min(1).max(4096)}).strict()
]);
const MAX=32768,MAX_INPUT=32768;
type Options={
 controller:Pick<StaffEnrollmentController,"begin"|"submit">;
 resolveOwner:(session:string)=>Promise<WebPrincipal|null>;
 now?:()=>number;
};
export function createStaffEnrollmentWorker(o:Options){
 let busy=false;
 const now=o.now??Date.now;
 const server=createServer({requestTimeout:10000,maxHeaderSize:4096},(req,res)=>{
  const send=(status:number,value:unknown)=>{
   if(res.destroyed||res.writableEnded)return;
   const body=JSON.stringify(value);
   if(Buffer.byteLength(body)>MAX)throw Error("STAFF_IPC_LIMIT");
   res.writeHead(status,{"content-type":"application/json","cache-control":"no-store",connection:"close"});
   res.end(body);
  };
  if(req.socket.remoteAddress!==undefined||req.method!=="POST"||req.url!=="/staff-enrollment"||
    req.headers.host!=="mobility-staff-enrollment"||req.headers["content-type"]!=="application/json"||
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
    if(!first||res.destroyed){send(403,{error:"OWNER_REQUIRED"});return;}
    const sameOwner=async()=>{const p=await owner();return !res.destroyed&&p?.subject===first.subject?p:null;};
    const result=v.action==="begin"?{csrf:staffNonce.parse(o.controller.begin(first,v.session))}:parseStaffEnrollmentView(await o.controller.submit(v.form,v.session,sameOwner));
    if(!await sameOwner()){send(403,{error:"OWNER_REQUIRED"});return;}
    send(200,result);
   }catch{send(400,{error:"STAFF_UNAVAILABLE"});}
   finally{clearTimeout(timer);busy=false;}
  })();
 });
 server.headersTimeout=5000;
 return server;
}
