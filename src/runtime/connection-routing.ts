// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure, fail-closed routing policy. No listener, credentials or network access.
import {WEB_CLIENT,WEB_CALLBACK} from "../auth/web-access.ts";
import {checkAuthorizationEntry} from "../auth/authorization-entry.ts";
export const origin="https://mobility.kairoseth.com";
export const resource=origin+"/mcp";
const realm="/realms/mobility-connection";
export const issuer=origin+realm;
const oidc=realm+"/protocol/openid-connect/";
export const clientId="mobility-chatgpt";
export const scope="mobility:read";
export const metadataPath="/.well-known/oauth-protected-resource/mcp";
export const asMetadataPath="/.well-known/oauth-authorization-server"+realm;
export const authorizationPath=oidc+"auth";
export const tokenPath=oidc+"token";
export const revocationPath=oidc+"revoke";
export function validCallback(s:string){
  return s==="https://chatgpt.com/connector_platform_oauth_redirect"||
    (/^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]+$/.test(s)&&s!=="https://chatgpt.com/connector/oauth/mobility-ci-fixture");
}
export function authorizationMetadata(){
  return {issuer,authorization_endpoint:origin+authorizationPath,token_endpoint:origin+tokenPath,
    revocation_endpoint:origin+revocationPath,jwks_uri:origin+oidc+"certs",
    scopes_supported:[scope],response_types_supported:["code"],grant_types_supported:["authorization_code","refresh_token"],
    token_endpoint_auth_methods_supported:["client_secret_basic"],revocation_endpoint_auth_methods_supported:["client_secret_basic"],
    code_challenge_methods_supported:["S256"],authorization_response_iss_parameter_supported:true};
}
export type Route=Readonly<{target:"mcp"|"issuer"|"metadata"|"web";path:string;kind?:"token"|"revoke"|"login"}>;
function browserSession(p:URLSearchParams,web:boolean){
  const allowed=new Set(["session_code","execution","client_id","tab_id","client_data","auth_session_id"]);
  for(const [k,v] of p){
    if(!allowed.has(k)||p.getAll(k).length!==1||!v||v.length>4096||/[\r\n\0]/.test(v))return false;
  }
  return (p.get("client_id")===clientId||(web&&p.get("client_id")===WEB_CLIENT))&&!!p.get("tab_id");
}
function webAuthorization(p:URLSearchParams){
  const keys=["client_id","redirect_uri","response_type","scope","state","code_challenge","code_challenge_method"];
  return [...p].length===keys.length&&keys.every(k=>p.getAll(k).length===1)&&
    p.get("client_id")===WEB_CLIENT&&p.get("redirect_uri")===WEB_CALLBACK&&p.get("response_type")==="code"&&p.get("scope")==="openid"&&
    p.get("code_challenge_method")==="S256"&&/^[A-Za-z0-9_-]{43}$/.test(p.get("state")??"")&&/^[A-Za-z0-9_-]{43}$/.test(p.get("code_challenge")??"");
}
export function selectRoute(method:string,url:string,callback:string,web=false,clientReview=false,staffEnrollment=false):Route|null{
  if(!validCallback(callback)||url.length>8192||!url.startsWith("/")||url.startsWith("//")||/[\r\n\\#\0]/.test(url))return null;
  let u:URL;try{u=new URL(url,origin);}catch{return null;}
  if(u.origin!==origin||u.pathname!==url.split("?")[0]||u.pathname.includes("%")||u.pathname.includes("//"))return null;
  const p=u.pathname;
  if(web&&((method==="GET"&&!u.search&&/^\/app(?:\/(login|dashboard|clients|opportunities|inventory|finance|users))?$/.test(p))||(method==="GET"&&p==="/app/callback"&&u.search)||(method==="POST"&&(p==="/app/logout"||(clientReview&&p==="/app/clients")||(staffEnrollment&&p==="/app/users"))&&!u.search)))return {target:"web",path:p+u.search};
  if(!u.search&&((p==="/mcp"&&["GET","POST","DELETE"].includes(method))||(p===metadataPath&&method==="GET")))return {target:"mcp",path:p};
  if(method==="GET"&&p===asMetadataPath&&!u.search)return {target:"metadata",path:p};
  if(method==="GET"&&p===authorizationPath){
    // ChatGPT requests OIDC/offline scopes even when only the MCP resource scope is advertised.
    // Negotiate only the existing read scope; never forward offline_access or additional claims.
    const params=u.searchParams;
    if(web&&webAuthorization(params))return {target:"issuer",path:p+u.search};
    if(params.getAll("scope").length===1&&params.get("scope")==="openid offline_access mobility:read"){
      params.set("scope",scope);
    }
    if(checkAuthorizationEntry(params,resource,callback)===null)return {target:"issuer",path:p+u.search};
  }
  if(method==="GET"&&!u.search&&[realm+"/.well-known/openid-configuration",oidc+"certs"].includes(p))return {target:"issuer",path:p};
  // Only login/common static resources, not the administrative or account-console themes.
  if(method==="GET"&&/^\/resources\/[A-Za-z0-9_-]+\/(?:login|common)\/[A-Za-z0-9_./-]+$/.test(p)&&p.split("/").every(x=>x!=="."&&x!==".."))return {target:"issuer",path:p+u.search};
  if(((p===realm+"/login-actions/authenticate"&&method==="POST")||
      (p===realm+"/login-actions/required-action"&&["GET","POST"].includes(method)))&&browserSession(u.searchParams,web))
    return {target:"issuer",path:p+u.search,...(method==="POST"?{kind:"login" as const}:{})};
  if(method==="POST"&&!u.search&&p===tokenPath)return {target:"issuer",path:p,kind:"token"};
  if(method==="POST"&&!u.search&&p===revocationPath)return {target:"issuer",path:p,kind:"revoke"};
  return null;
}
export function validOAuthForm(kind:"token"|"revoke",body:string,callback:string,authorization:string|undefined){
  if(!validCallback(callback)||body.length>65536||!authorization||authorization.length>1024||!/^Basic [A-Za-z0-9+/]+={0,2}$/i.test(authorization))return false;
  try{
    const encoded=authorization.slice(6),raw=Buffer.from(encoded,"base64");
    if(raw.toString("base64")!==encoded)return false;
    const basic=new TextDecoder("utf-8",{fatal:true}).decode(raw),i=basic.indexOf(":");
    if(i<1||decodeURIComponent(basic.slice(0,i).replace(/\+/g," "))!==clientId||
      !/^[a-f0-9]{64}$/.test(decodeURIComponent(basic.slice(i+1).replace(/\+/g," "))))return false;
  }catch{return false;}
  if(/%(?![0-9a-f]{2})/i.test(body))return false;
  const p=new URLSearchParams(body),grant=p.get("grant_type");
  const keys=kind==="revoke"?["token","token_type_hint","client_id"]:
    grant==="authorization_code"?["grant_type","code","code_verifier","redirect_uri","resource","client_id"]:
    grant==="refresh_token"?["grant_type","refresh_token","resource","client_id","scope"]:[];
  if(!keys.length||[...p].some(([k,v])=>!keys.includes(k)||p.getAll(k).length!==1||!v||v.length>16384||/[\r\n\0]/.test(v)))return false;
  if(p.has("client_id")&&p.get("client_id")!==clientId)return false;
  if(kind==="revoke")return !!p.get("token")&&(!p.has("token_type_hint")||["access_token","refresh_token"].includes(p.get("token_type_hint")!));
  if(grant==="authorization_code")return p.get("resource")===resource&&!!p.get("code")&&p.get("redirect_uri")===callback&&/^[A-Za-z0-9._~-]{43,128}$/.test(p.get("code_verifier")??"");
  return (!p.has("resource")||p.get("resource")===resource)&&!!p.get("refresh_token")&&(!p.has("scope")||p.get("scope")===scope);
}
