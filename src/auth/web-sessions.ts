// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Browser OAuth transaction/session laboratory. Provider must be trusted and fixed by server.
// Tokens remain server-side; optional refresh is bounded by an absolute session deadline.
import {createHash,randomBytes,timingSafeEqual} from "node:crypto";
import {WEB_ISSUER,WEB_CLIENT,WEB_CALLBACK,WebAccessPolicy} from "./web-access.ts";
const secret=()=>randomBytes(32).toString("base64url");
const hash=(v:string)=>createHash("sha256").update(v).digest("base64url");
const opaque=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_-]{43}$/.test(v);
const equal=(a:string,b:string)=>timingSafeEqual(Buffer.from(a),Buffer.from(b));
type TokenSet={accessToken:string;refreshToken?:string};
type Provider={exchange:(code:string,verifier:string)=>Promise<string|TokenSet>;introspect:(token:string)=>Promise<unknown>;refresh?:(token:string)=>Promise<TokenSet>};
type Session={token:string;refreshToken?:string;subject:string;expires:number;accessExpires:number;renewing?:Promise<void>};
const validToken=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=16384&&/^[A-Za-z0-9._~+\/-]+=*$/.test(v);
function tokens(raw:string|TokenSet){
 const v:TokenSet=typeof raw==="string"?{accessToken:raw}:raw;
 if(!v||!validToken(v.accessToken)||(v.refreshToken!==undefined&&!validToken(v.refreshToken)))throw Error("LOGIN_INVALID");
 return v;
}
export class WebSessions{
 #pending=new Map<string,{state:string;verifier:string;expires:number}>();
 #sessions=new Map<string,Session>();
 #policy:WebAccessPolicy;#provider:Provider;#now:()=>number;
 constructor(policy:WebAccessPolicy,provider:Provider,now=Date.now){this.#policy=policy;this.#provider=provider;this.#now=now;}
 #purge(){
   const now=this.#now();
   for(const [k,v] of this.#pending)if(v.expires<=now)this.#pending.delete(k);
   for(const [k,v] of this.#sessions)if(v.expires<=now)this.#sessions.delete(k);
 }
 begin(){
   this.#purge();if(this.#pending.size>=100)throw Error("LOGIN_CAPACITY");
   const cookie=secret(),state=secret(),verifier=secret();
   this.#pending.set(hash(cookie),{state,verifier,expires:this.#now()+300000});
   const q=new URLSearchParams({client_id:WEB_CLIENT,redirect_uri:WEB_CALLBACK,response_type:"code",scope:"openid",state,code_challenge:hash(verifier),code_challenge_method:"S256"});
   return {cookie,location:WEB_ISSUER+"/protocol/openid-connect/auth?"+q};
 }
 async complete(cookie:unknown,state:unknown,code:unknown,issuer:unknown){
   this.#purge();
   if(!opaque(cookie))throw Error("LOGIN_INVALID_COOKIE");
   if(!opaque(state))throw Error("LOGIN_INVALID_STATE");
   if(typeof code!=="string"||code.length<1||code.length>2048||!/^[A-Za-z0-9._~-]+$/.test(code))throw Error("LOGIN_INVALID_CODE");
   if(issuer!==WEB_ISSUER)throw Error("LOGIN_INVALID_ISSUER");
   const k=hash(cookie),p=this.#pending.get(k);
   if(!p)throw Error("LOGIN_PENDING_MISSING");
   if(!equal(state,p.state))throw Error("LOGIN_STATE_MISMATCH");
   this.#pending.delete(k); // no replay even when provider fails
   const set=tokens(await this.#provider.exchange(code,p.verifier));
   const principal=this.#policy.authorize(await this.#provider.introspect(set.accessToken),this.#now());
   if(!principal||this.#sessions.size>=100)throw Error("LOGIN_DENIED");
   const id=secret();
   const refreshToken=this.#provider.refresh?set.refreshToken:undefined;
   this.#sessions.set(hash(id),{token:set.accessToken,refreshToken,subject:principal.subject,accessExpires:principal.expiresAt,expires:Math.min(refreshToken?Number.MAX_SAFE_INTEGER:principal.expiresAt,this.#now()+900000)});
   return id;
 }
 async principal(cookie:unknown){
   this.#purge();if(!opaque(cookie))return null;
   const k=hash(cookie),s=this.#sessions.get(k);if(!s)return null;
   try{
     if(s.accessExpires<=this.#now()){
       if(!s.refreshToken||!this.#provider.refresh)throw Error("SESSION_EXPIRED");
       if(!s.renewing){
         const renew=this.#provider.refresh;
         const refreshToken=s.refreshToken;
         s.renewing=(async()=>{
           const set=tokens(await renew.call(this.#provider,refreshToken));
           const p=this.#policy.authorize(await this.#provider.introspect(set.accessToken),this.#now());
           if(!p||p.subject!==s.subject||s.expires<=this.#now()||this.#sessions.get(k)!==s)throw Error("SESSION_EXPIRED");
           s.token=set.accessToken;s.refreshToken=set.refreshToken;s.accessExpires=p.expiresAt;
         })().finally(()=>{s.renewing=undefined;});
       }
       await s.renewing;
     }
     const p=this.#policy.authorize(await this.#provider.introspect(s.token),this.#now());
     if(!p||p.subject!==s.subject||s.expires<=this.#now()||this.#sessions.get(k)!==s){this.#sessions.delete(k);return null;}
     return {...p,expiresAt:Math.min(p.expiresAt,s.expires)};
   }catch{this.#sessions.delete(k);return null;}
 }
 logout(cookie:unknown){if(opaque(cookie))this.#sessions.delete(hash(cookie));}
}
