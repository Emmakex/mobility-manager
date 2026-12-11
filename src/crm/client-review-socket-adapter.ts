// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Candidate web adapter, never a public endpoint or a credential-bearing writer.
import {request} from "node:http";
import {z} from "zod";
import {reviewNonce,parseClientReviewView,type ClientReviewPort} from "./client-review-view.ts";
const MAX=32768;
export const CLIENT_REVIEW_SOCKET="/run/mobility-client-review.sock";
export function createClientReviewSocketAdapter(socketPath=CLIENT_REVIEW_SOCKET):ClientReviewPort{
 if(!socketPath.startsWith("/")||socketPath.includes("\0"))throw Error("REVIEW_SOCKET_INVALID");
 async function call(value:unknown){
  try{
   const body=JSON.stringify(value);
   if(Buffer.byteLength(body)>MAX)throw Error();
   return await new Promise<unknown>((resolve,reject)=>{
    const req=request({socketPath,path:"/client-review",method:"POST",headers:{host:"mobility-client-review","content-type":"application/json","content-length":Buffer.byteLength(body),connection:"close"}},res=>{
     if(res.statusCode!==200||res.headers["content-type"]!=="application/json"){res.destroy();reject(Error());return;}
     const chunks:Buffer[]=[];let size=0;
     res.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>MAX){res.destroy();reject(Error());return;}chunks.push(chunk);});
     res.on("error",reject);res.on("aborted",()=>reject(Error()));
     res.on("end",()=>{try{resolve(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks))));}catch(e){reject(e);}});
    });
    const timer=setTimeout(()=>req.destroy(Error()),150000);
    req.once("close",()=>clearTimeout(timer));req.once("error",reject);req.end(body);
   });
  }catch{throw Error("REVIEW_IPC_UNAVAILABLE");}
 }
 return {
  async begin(p,session){
   if(p.role!=="owner"||p.workspaceId!=="mobility-owner"||p.expiresAt<=Date.now())throw Error("OWNER_REQUIRED");
   const result=await call({action:"begin",session:reviewNonce.parse(session)});
   return z.object({csrf:reviewNonce}).strict().parse(result).csrf;
  },
  async submit(raw,session,currentOwner){
   const owner=await currentOwner();
   if(!owner||owner.role!=="owner"||owner.workspaceId!=="mobility-owner"||owner.expiresAt<=Date.now())throw Error("OWNER_REQUIRED");
   if(Buffer.byteLength(raw)>4096)throw Error("FORM_LIMIT");
   const result=parseClientReviewView(await call({action:"submit",session:reviewNonce.parse(session),form:raw}));
   const again=await currentOwner();
   if(!again||again.role!=="owner"||again.workspaceId!=="mobility-owner"||again.subject!==owner.subject||again.expiresAt<=Date.now())throw Error("OWNER_REQUIRED");
   return result;
  }
 };
}
