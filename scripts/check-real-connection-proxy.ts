// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Hosted CI only, using the disposable production-shaped disabled-owner realm.
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {request} from "node:http";
import {randomBytes,createHash} from "node:crypto";
import {spawn} from "node:child_process";
import {WebAccessPolicy,WEB_CLIENT,WEB_ISSUER} from "../src/auth/web-access.ts";
import {DASHBOARD_LABELS} from "../src/crm/schema.ts";
import {WebSessions} from "../src/auth/web-sessions.ts";
import {createPrivateWebProvider} from "../src/auth/private-web-provider.ts";
import {startPrivateWebLab} from "../src/runtime/private-web-lab.ts";
import {MobilityResourcePolicy} from "../src/auth/mcp-resource.ts";
import {createPrivateConnectionIntrospector} from "../src/auth/private-connection-introspection.ts";
import {startMobilityConnectionGateway} from "../src/mcp/oauth-http-lab.ts";
import {startPrivateConnectionProxy} from "../src/runtime/connection-proxy.ts";
import {origin,issuer,resource,clientId,scope,authorizationPath,tokenPath,asMetadataPath,metadataPath} from "../src/runtime/connection-routing.ts";
if(process.env.GITHUB_ACTIONS!=="true"||process.env.RUNNER_ENVIRONMENT!=="github-hosted")throw Error("CI_ONLY");
const home=process.env.HOME!;
const host=new URL(origin).host;
const realm="/realms/mobility-connection";
const loadCa=()=>readFile(join(home,".mobility-identity-staging","tls.crt"),"utf8");
const config=JSON.parse(await readFile(join(home,".mobility-connection-staging","private.json"),"utf8")) as {callback:string;subject:string;clientSecret:string;rpSecret:string;resource:string;issuer:string};
let stage="CONFIG";
function require(value:unknown){if(!value)throw Error("CHECK_FAILED");}
function status(actual:number,expected:number){if(actual!==expected){console.error("MOBILITY_PROXY_HTTP_STATUS="+actual+" EXPECTED="+expected);throw Error("HTTP_STATUS");}}
function call(port:number,path:string,headers:Record<string,string>={},body?:string){
  return new Promise<{status:number;body:string;location:string;challenge:string}>((resolve,reject)=>{
    const req=request({hostname:"127.0.0.1",port,path,method:body===undefined?"GET":"POST",agent:false,signal:AbortSignal.timeout(20000),headers:{host,...headers,...(body===undefined?{}:{"content-length":String(Buffer.byteLength(body))})}},res=>{
      const chunks:Buffer[]=[];let size=0;
      res.on("data",chunk=>{const b=Buffer.from(chunk);size+=b.length;if(size>4*1024*1024){res.destroy();reject(Error("RESPONSE_LIMIT"));}else chunks.push(b);});
      res.on("error",reject);res.on("aborted",()=>reject(Error("RESPONSE_ABORTED")));res.on("end",()=>resolve({status:res.statusCode??0,body:Buffer.concat(chunks).toString("utf8"),location:String(res.headers.location??""),challenge:String(res.headers["www-authenticate"]??"")}));
    });req.on("error",reject);req.end(body);
  });
}
try{
  require(config.resource===resource&&config.issuer===issuer&&config.callback==="https://chatgpt.com/connector_platform_oauth_redirect");
  const introspect=createPrivateConnectionIntrospector({clientId:resource,clientSecret:config.clientSecret,loadCa});
  const gateway=await startMobilityConnectionGateway(new MobilityResourcePolicy({resource,issuer,clientId,ownerSubject:config.subject,workspaceId:"ci-disposable"},{introspect,profile:"status"}));
  try{
    const webSecret=randomBytes(32).toString("hex");
    const policy=new WebAccessPolicy({workspaceId:"mobility-owner",ownerSubject:config.subject,members:[{subject:config.subject,role:"owner",enabled:true}]});
    const provider=createPrivateWebProvider({clientSecret:webSecret,loadCa});
    // Hosted disposable CI only: report fixed stages and boolean claim checks, never raw values.
    const diagnosticProvider={
      async exchange(code:string,verifier:string){
        console.log("MOBILITY_WEB_EXCHANGE_STARTED");
        try{
          const result=await provider.exchange(code,verifier);
          console.log("MOBILITY_WEB_EXCHANGE_OK");return result;
        }catch(e){
          const category=e instanceof Error&&e.message==="WEB_PROVIDER_UNAVAILABLE"?"TRANSPORT_OR_HTTP":e instanceof Error&&e.message==="INVALID_WEB_EXCHANGE"?"INPUT":"RESPONSE_SCHEMA";
          console.log("MOBILITY_WEB_EXCHANGE_FAILED_"+category);throw e;
        }
      },
      async introspect(token:string){
        console.log("MOBILITY_WEB_INTROSPECTION_STARTED");
        try{
          const v=await provider.introspect(token);
          const c=v as Record<string,unknown>;
          const scopes=typeof c.scope==="string"?c.scope.split(" "):[];
          console.log("MOBILITY_WEB_CLAIM_CHECKS "+JSON.stringify({
            active:c.active===true,issuer:c.iss===WEB_ISSUER,subject:c.sub===config.subject,
            client:c.client_id===WEB_CLIENT,azp:c.azp===WEB_CLIENT,
            audience:c.aud===WEB_CLIENT||(Array.isArray(c.aud)&&c.aud.length===1&&c.aud[0]===WEB_CLIENT),
            expiry:typeof c.exp==="number"&&c.exp*1000>Date.now(),
            notBefore:c.nbf===undefined||(typeof c.nbf==="number"&&c.nbf*1000<=Date.now()),
            bearer:c.token_type===undefined||c.token_type==="Bearer",
            openid:scopes.includes("openid"),emptyScope:c.scope==="",scopePresent:typeof c.scope==="string",
            allowedScopes:scopes.every(s=>["openid","profile","email"].includes(s)),
            policyAccepted:policy.authorize(v)!==null
          }));return v;
        }catch(e){console.log("MOBILITY_WEB_INTROSPECTION_FAILED");throw e;}
      },
      refresh:provider.refresh
    };
    const sessions=new WebSessions(policy,diagnosticProvider);
    const empty=()=>({source:"google-sheets",asOf:new Date().toISOString(),total:0,nextOffset:null,rows:[]});
    const web=await startPrivateWebLab({policy,sessions,reader:{dashboard:()=>({source:"google-sheets",asOf:new Date().toISOString(),actualResultsAvailable:true,currency:"EUR",taxBasis:"net-of-VAT",metrics:DASHBOARD_LABELS.map(label=>({label,transport:0,automotive:0,total:0})),financial:["Transportes","Automoción","Común","TOTAL"].map(line=>({line,revenueCents:0,directCostCents:0,directMarginCents:0,overheadCents:0,operatingEstimateCents:0})),inventoryCount:0,capacityPerTab:300,warnings:["Only formula sentinel presence checked","Snapshot spans multiple requests; concurrent edits may affect consistency","Operating result excludes tax, depreciation and owner remuneration"]}),listClients:empty,listOpportunities:empty,listInventory:empty},port:18087,onDiagnostic:category=>console.log("MOBILITY_WEB_CALLBACK_REJECTED_"+category)});
    try{
    const app=await startPrivateConnectionProxy({callback:config.callback,loadCa,web:true});
    require(app.port===18086);
    try{
      stage="AS_METADATA";
      const m=await call(app.port,asMetadataPath);status(m.status,200);require(JSON.parse(m.body).issuer===issuer);
      stage="MCP_METADATA";
      const pm=await call(app.port,metadataPath);status(pm.status,200);require(JSON.parse(pm.body).resource===resource);
      stage="ISSUER_DISCOVERY";
      const d=await call(app.port,realm+"/.well-known/openid-configuration");status(d.status,200);require(JSON.parse(d.body).issuer===issuer);
      stage="ISSUER_JWKS";
      const keys=await call(app.port,realm+"/protocol/openid-connect/certs");status(keys.status,200);require(JSON.parse(keys.body).keys.length>0);
      console.log("MOBILITY_REAL_PROXY_DISCOVERY_OK");
      stage="AUTHORIZATION";
      const verifier=randomBytes(48).toString("base64url"),state=randomBytes(24).toString("hex");
      const p=new URLSearchParams({client_id:clientId,response_type:"code",redirect_uri:config.callback,scope,state,resource,code_challenge:createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"S256",prompt:"none"});
      const r=await call(app.port,authorizationPath+"?"+p);
      require([301,302,303,307,308].includes(r.status)&&r.location.startsWith(config.callback+"?"));
      const q=new URL(r.location).searchParams;
      require(q.get("state")===state&&q.get("iss")===issuer&&q.get("error")==="login_required"&&!q.has("code"));
      console.log("MOBILITY_REAL_PROXY_RFC9207_OK");
      p.delete("prompt");
      const login=await call(app.port,authorizationPath+"?"+p);
      require(login.status===200&&login.body.includes("kc-form-login"));
      console.log("MOBILITY_REAL_PROXY_LOGIN_PAGE_OK");
      stage="MCP_NEGATIVE";
      const rpc=JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list"});
      const headers={"content-type":"application/json","accept":"application/json, text/event-stream"};
      const missing=await call(app.port,"/mcp",headers,rpc);require(missing.status===401&&missing.challenge.includes("resource_metadata="));
      const invalid=await call(app.port,"/mcp",{...headers,authorization:"Bearer invalid-fixture"},rpc);
      require(invalid.status===401&&invalid.challenge.includes('error="invalid_token"'));
      console.log("MOBILITY_REAL_PROXY_PRIVATE_INTROSPECTION_OK");
      stage="DENIED_ROUTES";
      for(const path of ["/admin","/realms/master/.well-known/openid-configuration","/realms/mobility-workload/protocol/openid-connect/token",realm+"/protocol/openid-connect/token/introspect",realm+"/account",realm+"/login-actions/registration"]){
        require((await call(app.port,path)).status===404);
        require((await call(app.port,path,{"content-type":"application/x-www-form-urlencoded"},"token=fixture")).status===404);
      }
      p.set("scope","mobility:write");require((await call(app.port,authorizationPath+"?"+p)).status===404);
      const basic="Basic "+Buffer.from(clientId+":"+config.rpSecret).toString("base64");
      require((await call(app.port,tokenPath,{"content-type":"application/x-www-form-urlencoded",authorization:basic},"grant_type=password")).status===400);
      console.log("MOBILITY_REAL_PROXY_FORBIDDEN_ROUTES_OK");
      console.log("MOBILITY_REAL_DISABLED_OWNER_PROXY_SMOKE_OK");
      stage="DISPOSABLE_ENROLLMENT";
      await new Promise<void>((ok,fail)=>{
        const child=spawn("python3",["scripts/connection-enrollment-lab.py",String(app.port)],{stdio:["pipe","inherit","inherit"]});
        child.stdin.on("error",fail);child.stdin.end(webSecret);
        child.once("error",fail);child.once("exit",code=>code===0?ok():fail(Error("ENROLLMENT_FAILED")));
      });
    }finally{await app.close();}
    }finally{await web.close();}
  }finally{await gateway.close();}
}catch{console.error("MOBILITY_REAL_PROXY_CHECK_FAILED_STAGE="+stage);process.exitCode=1;}
