// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Candidate web adapter. No administrative client secret or provider token.
import {request} from "node:http";
import {z} from "zod";
import {staffNonce,parseStaffEnrollmentView,type StaffEnrollmentPort} from "./staff-enrollment-view.ts";
const MAX=32768;
export const STAFF_ENROLLMENT_SOCKET="/run/mobility-staff-enrollment.sock";
export function createStaffEnrollmentSocketAdapter(socketPath=STAFF_ENROLLMENT_SOCKET):StaffEnrollmentPort{
 if(!socketPath.startsWith("/")||socketPath.includes("\0"))throw Error("STAFF_SOCKET_INVALID");
 async function call(value:unknown){
  try{
   const body=JSON.stringify(value);
   if(Buffer.byteLength(body)>MAX)throw Error();
   return await new Promise<unknown>((resolve,reject)=>{
    const req=request({socketPath,path:"/staff-enrollment",method:"POST",headers:{host:"mobility-staff-enrollment","content-type":"application/json","content-length":Buffer.byteLength(body),connection:"close"}},res=>{
     if(res.statusCode!==200||res.headers["content-type"]!=="application/json"){res.destroy();reject(Error());return;}
     const chunks:Buffer[]=[];let size=0;
     res.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>MAX){res.destroy();reject(Error());return;}chunks.push(chunk);});
     res.on("error",reject);res.on("aborted",()=>reject(Error()));
     res.on("end",()=>{try{resolve(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks))));}catch(e){reject(e);}});
    });
    const timer=setTimeout(()=>req.destroy(Error()),150000);
    req.once("close",()=>clearTimeout(timer));req.once("error",reject);req.end(body);
   });
  }catch{throw Error("STAFF_IPC_UNAVAILABLE");}
 }
 return {
  async begin(p,session){
   if(p.role!=="owner"||p.workspaceId!=="mobility-owner"||p.expiresAt<=Date.now())throw Error("OWNER_REQUIRED");
   const result=await call({action:"begin",session:staffNonce.parse(session)});
   return z.object({csrf:staffNonce}).strict().parse(result).csrf;
  },
  async submit(raw,session,currentOwner){
   const owner=await currentOwner();
   if(!owner||owner.role!=="owner"||owner.workspaceId!=="mobility-owner"||owner.expiresAt<=Date.now())throw Error("OWNER_REQUIRED");
   if(Buffer.byteLength(raw)>4096)throw Error("FORM_LIMIT");
   const result=parseStaffEnrollmentView(await call({action:"submit",session:staffNonce.parse(session),form:raw}));
   const again=await currentOwner();
   if(!again||again.role!=="owner"||again.workspaceId!=="mobility-owner"||again.subject!==owner.subject||again.expiresAt<=Date.now())throw Error("OWNER_REQUIRED");
   return result;
  }
 };
}
