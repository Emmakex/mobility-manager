// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Protected-resource policy. Trusted introspection is injected; no token issuer here.
export const READ_SCOPE="mobility:read";
export const STATUS_TOOL="mobility_get_status";
export type ResourceProfile="read"|"status"|"dashboard"|"records";
export const READ_TOOLS=Object.freeze([
  "mobility_get_dashboard","crm_list_clients","crm_list_opportunities","vehicle_list_inventory",
  "transport_calculate_margin","transport_calculate_quote","vehicle_evaluate_purchase"
] as const);
export type ResourceConfig=Readonly<{resource:string;issuer:string;clientId:string;ownerSubject:string;workspaceId:string}>;
export type Authorization={ok:true;actorId:string;workspaceId:string}|{ok:false;status:401|403|503;challenge?:string};
type Options={introspect:(token:string)=>Promise<unknown>;now?:()=>number;profile?:ResourceProfile};
function canonical(value:string){
  const u=new URL(value);
  if(u.protocol!=="https:"||u.href!==value||u.username||u.password||u.search||u.hash)throw Error("INVALID_RESOURCE_CONFIG");
  return u;
}
function record(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==="object"&&!Array.isArray(v);}
const identifier=/^[A-Za-z0-9._:-]{1,128}$/;
export class MobilityResourcePolicy {
  #config:ResourceConfig;
  #options:Options;
  readonly metadataUrl:string;
  constructor(config:ResourceConfig,options:Options){
    const resource=canonical(config.resource);
    canonical(config.issuer);
    if(resource.pathname!=="/mcp"||config.issuer===config.resource||config.issuer.endsWith("/realms/mobility-workload")||
      config.clientId!=="mobility-chatgpt"||!identifier.test(config.ownerSubject)||!identifier.test(config.workspaceId))throw Error("INVALID_RESOURCE_CONFIG");
    this.#config=Object.freeze({...config});
    if(options.profile!==undefined&&options.profile!=="read"&&options.profile!=="status"&&options.profile!=="dashboard"&&options.profile!=="records")throw Error("INVALID_RESOURCE_PROFILE");
    this.#options=Object.freeze({...options});
    this.metadataUrl=resource.origin+"/.well-known/oauth-protected-resource/mcp";
  }
  get profile():ResourceProfile{return this.#options.profile??"read";}
  metadata(){return {resource:this.#config.resource,authorization_servers:[this.#config.issuer],scopes_supported:[READ_SCOPE],bearer_methods_supported:["header"]};}
  #deny(status:401|403,missing=false):Authorization{
    const error=missing?"":status===401?', error="invalid_token"':', error="insufficient_scope"';
    return {ok:false,status,challenge:'Bearer resource_metadata="'+this.metadataUrl+'", scope="'+READ_SCOPE+'"'+error};
  }
  async authorize(header:string|undefined,tool?:string):Promise<Authorization>{
    if(header===undefined)return this.#deny(401,true);
    if(typeof header!=="string"||header.length>16384||!/^Bearer [A-Za-z0-9._~+\/-]+=*$/i.test(header))return this.#deny(401);
    let claims:unknown;
    try{claims=await this.#options.introspect(header.slice(7));}catch{return {ok:false,status:503};}
    const now=Math.floor((this.#options.now??Date.now)()/1000);
    if(!record(claims)||claims.active!==true||claims.iss!==this.#config.issuer||
      claims.sub!==this.#config.ownerSubject||claims.client_id!==this.#config.clientId||
      typeof claims.exp!=="number"||!Number.isSafeInteger(claims.exp)||claims.exp<=now||
      (claims.nbf!==undefined&&(typeof claims.nbf!=="number"||!Number.isSafeInteger(claims.nbf)||claims.nbf>now))||
      (claims.token_type!==undefined&&claims.token_type!=="Bearer"))return this.#deny(401);
    const audience=typeof claims.aud==="string"?[claims.aud]:claims.aud;
    if(!Array.isArray(audience)||audience.length!==1||audience[0]!==this.#config.resource)return this.#deny(401);
    // Initial profile grants only read/pure calculation. Do not silently accept additional scopes.
    if(claims.scope!==READ_SCOPE)return this.#deny(403);
    if(tool!==undefined&&!(this.profile==="status"?tool===STATUS_TOOL:this.profile==="dashboard"?(tool===STATUS_TOOL||tool==="mobility_get_dashboard"):(this.profile==="records"&&tool===STATUS_TOOL)||READ_TOOLS.some(name=>name===tool)))return this.#deny(403);
    return {ok:true,actorId:this.#config.ownerSubject,workspaceId:this.#config.workspaceId};
  }
}
