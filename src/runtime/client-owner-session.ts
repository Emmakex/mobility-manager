// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Independent browser owner authentication candidate. No MCP credentials or write permissions.
// Generated secret only; actual credential provisioning is a separate deployment gate.
import {createHash,randomBytes,scrypt,timingSafeEqual} from "node:crypto";
import {z} from "zod";
const hex=z.string().regex(/^[a-f0-9]{64}$/);
const verifierSchema=z.object({salt:hex,digest:z.string().regex(/^[a-f0-9]{128}$/)}).strict();
type Verifier=z.infer<typeof verifierSchema>;
const random=()=>randomBytes(32).toString("hex");
const digest=(v:string)=>createHash("sha256").update(v).digest();
function derive(secret:string,salt:string):Promise<Buffer>{
 return new Promise((ok,fail)=>scrypt(secret,Buffer.from(salt,"hex"),64,{N:32768,r:8,p:1,maxmem:64*1024*1024},(e,key)=>e?fail(e):ok(key)));
}
export async function makeOwnerVerifier(secret:string):Promise<Verifier>{
 const input=hex.parse(secret),salt=random(),key=await derive(input,salt);
 try{return {salt,digest:key.toString("hex")};}finally{key.fill(0);}
}
export function ownerPasswordVerifier(raw:unknown){
 const v=verifierSchema.parse(raw);
 return async(secret:string)=>{
   if(!hex.safeParse(secret).success)return false;
   const key=await derive(secret,v.salt);
   try{return timingSafeEqual(key,Buffer.from(v.digest,"hex"));}finally{key.fill(0);}
 };
}
type Binding={requestId:string;fingerprint:string;expiresAt:number};
type Challenge=Binding&{digest:Buffer;deadline:number};
type Session={digest:Buffer;deadline:number;challenge?:Challenge};
function equal(token:string|undefined,expected:Buffer){
 return typeof token==="string"&&hex.safeParse(token).success&&timingSafeEqual(digest(token),expected);
}
export class OwnerReviewSessions{
 #session?:Session;#attempts:number[]=[];#busy=false;
 #verify:(secret:string)=>Promise<boolean>;#now:()=>number;
 constructor(verify:(secret:string)=>Promise<boolean>,now=Date.now){this.#verify=verify;this.#now=now;}
 async login(secret:string){
   const now=this.#now();this.#attempts=this.#attempts.filter(t=>t>now-300000);
   if(this.#busy||this.#attempts.length>=5)return null;
   this.#attempts.push(now);
   if(!hex.safeParse(secret).success)return null;
   this.#busy=true;
   try{
     if(!await this.#verify(secret))return null;
     const token=random();this.#session={digest:digest(token),deadline:this.#now()+600000};
     this.#attempts=[];return token;
   }finally{this.#busy=false;}
 }
 #get(token:string|undefined){
   const s=this.#session;
   return s&&s.deadline>this.#now()&&equal(token,s.digest)?s:undefined;
 }
 authenticated(token:string|undefined){return Boolean(this.#get(token));}
 issue(token:string|undefined,b:Binding){
   const s=this.#get(token);
   if(!s||!Number.isFinite(b.expiresAt)||b.expiresAt<=this.#now())throw Error("REVIEW_EXPIRED");
   z.string().uuid().parse(b.requestId);hex.parse(b.fingerprint);
   const csrf=random();s.challenge={...b,digest:digest(csrf),deadline:Math.min(b.expiresAt,s.deadline,this.#now()+300000)};
   return csrf;
 }
 consume(token:string|undefined,csrf:string,b:Omit<Binding,"expiresAt">){
   const s=this.#get(token),c=s?.challenge;
   if(!s||!c||c.deadline<=this.#now()||c.requestId!==b.requestId||c.fingerprint!==b.fingerprint||!equal(csrf,c.digest))return false;
   delete s.challenge;return true;
 }
 logout(token:string|undefined){if(this.#get(token))this.#session=undefined;}
}
