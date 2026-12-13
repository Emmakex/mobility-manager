// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Single-company web access. Web identities are deliberately distinct from MCP authorization.
import {z} from "zod";
export const WEB_ISSUER="https://mobility.kairoseth.com/realms/mobility-connection";
export const WEB_CLIENT="mobility-web";
export const WEB_ORIGIN="https://mobility.kairoseth.com";
export const WEB_CALLBACK=WEB_ORIGIN+"/app/callback";
const role=z.enum(["owner","admin","commercial","operator","driver","accounting","reader"]);
export type WebRole=z.infer<typeof role>;
export const WEB_MODULES=["dashboard","clients","opportunities","inventory","finance","users"] as const;
export type WebModule=typeof WEB_MODULES[number];
const roles:Readonly<Record<WebRole,readonly WebModule[]>>={
 owner:WEB_MODULES,admin:["dashboard","clients","opportunities","inventory","finance"],
 commercial:["clients","opportunities"],operator:["inventory"],driver:[],
 accounting:["dashboard","finance"],reader:["dashboard"]
};
const subject=z.string().uuid();
const membership=z.object({subject,role,enabled:z.boolean()}).strict();
const config=z.object({workspaceId:z.literal("mobility-owner"),ownerSubject:subject,members:z.array(membership).min(1).max(100)}).strict();
export type WebPrincipal=Readonly<{subject:string;workspaceId:"mobility-owner";role:WebRole;expiresAt:number}>;
export type WebMembershipView=Readonly<{subject:string;role:WebRole;enabled:boolean;self:boolean;modules:readonly WebModule[]}>;
export class WebAccessPolicy{
 #owner:string;#members=new Map<string,z.infer<typeof membership>>();
 readonly #loadStaff?:()=>unknown;
 constructor(input:unknown,loadStaff?:()=>unknown){
   this.#loadStaff=loadStaff;
   const c=config.parse(input);this.#owner=c.ownerSubject;
   for(const m of c.members){
     if(this.#members.has(m.subject)||((m.role==="owner")!==(m.subject===this.#owner)))throw Error("INVALID_MEMBERSHIP");
     this.#members.set(m.subject,Object.freeze({...m}));
   }
   if(!this.#members.get(this.#owner)?.enabled)throw Error("OWNER_REQUIRED");
 }
 // A trusted read-only staff store supplies additions. It can never override
 // the bootstrap owner or any statically configured member. Fail closed for
 // dynamic members if custody/validation fails, preserving bootstrap access.
 #effective(){
   if(!this.#loadStaff)return this.#members;
   try{
     const staff=z.array(membership.extend({role:z.enum(["admin","commercial","operator","driver","accounting","reader"])})).max(99).parse(this.#loadStaff());
     const result=new Map(this.#members);
     for(const m of staff){if(result.has(m.subject)||result.size>=100)throw Error("STAFF_MEMBERSHIP_CONFLICT");result.set(m.subject,Object.freeze({...m}));}
     return result;
   }catch{return this.#members;}
 }
 // Only a trusted provider adapter may produce this introspection response.
 // Unverified browser JWTs or caller-submitted role claims must never reach this method.
 authorize(claims:unknown,now=Date.now()):WebPrincipal|null{
   const c=z.object({active:z.literal(true),iss:z.literal(WEB_ISSUER),sub:subject,client_id:z.literal(WEB_CLIENT),aud:z.union([z.literal(WEB_CLIENT),z.tuple([z.literal(WEB_CLIENT)])]),exp:z.number().int().positive().max(253402300799),nbf:z.number().int().optional(),token_type:z.literal("Bearer").optional(),scope:z.string().max(512)}).passthrough().safeParse(claims);
   if(!c.success||!Number.isFinite(now)||c.data.exp*1000<=now||(c.data.nbf!==undefined&&c.data.nbf*1000>now))return null;
   const scopes=c.data.scope.split(" ");
   if(!scopes.includes("openid")||scopes.some(s=>!["openid","profile","email"].includes(s)))return null;
   const m=this.#effective().get(c.data.sub);
   if(!m?.enabled)return null;
   return Object.freeze({subject:m.subject,workspaceId:"mobility-owner",role:m.role,expiresAt:c.data.exp*1000});
 }
 permits(p:WebPrincipal,module:WebModule,now=Date.now()){
   const m=this.#effective().get(p.subject);
   return p.workspaceId==="mobility-owner"&&p.expiresAt>now&&m?.enabled===true&&m.role===p.role&&roles[m.role].includes(module);
 }
 modules(p:WebPrincipal,now=Date.now()){return WEB_MODULES.filter(m=>this.permits(p,m,now));}
 // Owner-only projection of configured membership, not a live Keycloak user directory.
 // No credentials, claims, names, email, sessions or provider administration.
 membershipDirectory(p:WebPrincipal,now=Date.now()):readonly WebMembershipView[]{
   if(!this.permits(p,"users",now)||p.role!=="owner"||p.subject!==this.#owner)throw Error("MEMBERSHIP_DIRECTORY_DENIED");
   return Object.freeze([...this.#effective().values()].sort((a,b)=>a.subject===this.#owner?-1:b.subject===this.#owner?1:a.subject.localeCompare(b.subject)).map(m=>Object.freeze({
     subject:m.subject,role:m.role,enabled:m.enabled,self:m.subject===p.subject,
     modules:Object.freeze(m.enabled?WEB_MODULES.filter(v=>roles[m.role].includes(v)):[])
   })));
 }
}
