// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Fixed staff-only operations. This adapter does not grant Keycloak administrative permissions.
import {z} from "zod";
import {request} from "node:https";
import {enrollment,type StaffEnrollment} from "./staff-enrollment.ts";
const base="/admin/realms/mobility-connection";
const groupPath="/mobility-web-staff";
const uuid=z.string().uuid();
const actions=["CONFIGURE_TOTP","UPDATE_PASSWORD"];
type Call={method:"GET"|"POST"|"PUT";path:string;body?:unknown;token:string;ca:string};
type Reply={status:number;location?:string;body?:unknown};
type Send=(call:Call)=>Promise<Reply>;
function localSend(c:Call):Promise<Reply>{
 return new Promise((ok,fail)=>{
  const body=c.body===undefined?undefined:JSON.stringify(c.body);
  const req=request({hostname:"127.0.0.1",port:18446,path:c.path,method:c.method,ca:c.ca,rejectUnauthorized:true,agent:false,signal:AbortSignal.timeout(3000),headers:{Authorization:"Bearer "+c.token,Accept:"application/json",...(body===undefined?{}:{"Content-Type":"application/json","Content-Length":Buffer.byteLength(body)})}},res=>{
   const chunks:Buffer[]=[];let n=0;
   res.on("data",v=>{const c=Buffer.from(v);n+=c.length;if(n>131072)res.destroy(Error("STAFF_PROVIDER_LIMIT"));else chunks.push(c);});
   res.on("error",()=>fail(Error("STAFF_PROVIDER_UNAVAILABLE")));res.on("aborted",()=>fail(Error("STAFF_PROVIDER_UNAVAILABLE")));
   res.on("end",()=>{try{ok({status:res.statusCode??0,location:res.headers.location,body:n?JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks))):undefined});}catch{fail(Error("STAFF_PROVIDER_UNAVAILABLE"));}});
  });req.on("error",()=>fail(Error("STAFF_PROVIDER_UNAVAILABLE")));req.end(body);
 });
}
const user=z.object({id:uuid,username:z.string(),email:z.string(),firstName:z.string(),lastName:z.string(),enabled:z.boolean(),emailVerified:z.boolean(),requiredActions:z.array(z.string()),attributes:z.record(z.string(),z.array(z.string())).optional()}).passthrough();
export function staffIdentityAdapter(config:{ownerSubject:string;groupId:string;token:()=>Promise<string>;loadCa:()=>Promise<string>},send:Send=localSend){
 const owner=uuid.parse(config.ownerSubject),group=uuid.parse(config.groupId);
 // Only a freshly created verified identity in this adapter instance may be enabled.
 const pending=new Map<string,StaffEnrollment>();
 const call=async(method:Call["method"],path:string,body?:unknown)=>{
  const token=await config.token(),ca=await config.loadCa();
  if(!/^[A-Za-z0-9._~-]{20,16384}$/.test(token)||!ca||ca.length>32768)throw Error("STAFF_PROVIDER_CONFIG");
  return send({method,path,body,token,ca});
 };
 const expect=(r:Reply,status:number)=>{if(r.status!==status)throw Error("STAFF_PROVIDER_UNEXPECTED_STATUS");return r.body;};
 const verify=async(id:string,input:StaffEnrollment,enabled:boolean)=>{
  if(id===owner)throw Error("USER_OWNER_IMMUTABLE");
  const u=user.parse(expect(await call("GET",base+"/users/"+id),200));
  if(u.id!==id||u.username!==input.email||u.email!==input.email||u.firstName!==input.firstName||u.lastName!==input.lastName||u.enabled!==enabled||u.emailVerified||JSON.stringify([...u.requiredActions].sort())!==JSON.stringify(actions))throw Error("STAFF_IDENTITY_MISMATCH");
  const groups=z.array(z.object({id:uuid,path:z.string()}).passthrough()).parse(expect(await call("GET",base+"/users/"+id+"/groups"),200));
  const count=z.object({count:z.literal(1)}).parse(expect(await call("GET",base+"/users/"+id+"/groups/count"),200));
  if(count.count!==1||groups.length!==1||groups[0].id!==group||groups[0].path!==groupPath)throw Error("STAFF_GROUP_MISMATCH");
 };
 return {
  async createDisabled(raw:StaffEnrollment,password:string){
   const input=enrollment.parse(raw);
   if(!/^[A-Za-z0-9_-]{32}!Aa7$/.test(password)||pending.size>=100)throw Error("STAFF_CREATE_INVALID");
   // Do not request global user search privileges. Keycloak enforces unique
   // usernames and emails; production must certify duplicateEmailsAllowed=false.
   // A conflict or uncertain create is never retried or resolved by name.
   const res=await call("POST",base+"/users",{username:input.email,email:input.email,firstName:input.firstName,lastName:input.lastName,enabled:false,emailVerified:false,requiredActions:actions,groups:[groupPath],credentials:[{type:"password",value:password,temporary:true}]});
   if(res.status===409)throw Error("STAFF_DUPLICATE");
   expect(res,201);
   if(!res.location)throw Error("STAFF_CREATE_UNCERTAIN");
   const u=new URL(res.location,"https://127.0.0.1:18446");
   const prefix=base+"/users/";
   if(!u.pathname.startsWith(prefix)||u.search||u.hash)throw Error("STAFF_CREATE_UNCERTAIN");
   const id=uuid.parse(u.pathname.slice(prefix.length));
   await verify(id,input,false);pending.set(id,input);return id;
  },
  async enableNew(rawId:string,raw:StaffEnrollment){
   const id=uuid.parse(rawId),input=enrollment.parse(raw),saved=pending.get(id);
   if(id===owner||!saved||JSON.stringify(saved)!==JSON.stringify(input))throw Error("STAFF_ENABLE_INVALID");
   pending.delete(id); // No retry even on a lost response.
   await verify(id,input,false);
   expect(await call("PUT",base+"/users/"+id,{enabled:true}),204);
   await verify(id,input,true);
  }
 };
}
