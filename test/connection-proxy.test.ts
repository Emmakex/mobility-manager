import test from "node:test";
import assert from "node:assert/strict";
import {request} from "node:http";
import {createServer as createHttpsServer,request as httpsRequest} from "node:https";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {startConnectionProxy,trustedCa,privateIssuerTls,webReferrerPolicy} from "../src/runtime/connection-proxy.ts";
import {origin,resource,clientId,scope,authorizationPath,tokenPath,asMetadataPath} from "../src/runtime/connection-routing.ts";
const cb="https://chatgpt.com/connector_platform_oauth_redirect";
const host="mobility.kairoseth.com";
function call(port:number,path:string,headers:Record<string,string>={},body?:string){
  return new Promise<{status:number;body:string}>((resolve,reject)=>{
    const req=request({hostname:"127.0.0.1",port,path,method:body===undefined?"GET":"POST",agent:false,signal:AbortSignal.timeout(5000),headers:{host,...headers,...(body===undefined?{}:{"content-length":String(Buffer.byteLength(body))})}},res=>{
      const chunks:Buffer[]=[];res.on("data",b=>chunks.push(Buffer.from(b)));res.on("error",reject);res.on("end",()=>resolve({status:res.statusCode??0,body:Buffer.concat(chunks).toString()}));
    });req.on("error",reject);req.end(body);
  });
}
function fixture(){
  const dir=mkdtempSync(join(tmpdir(),"mobility-proxy-"));
  try{
    execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","2","-subj","/CN=fixture","-addext","subjectAltName=IP:127.0.0.1","-keyout",join(dir,"key"),"-out",join(dir,"cert")],{stdio:"ignore"});
    return readFileSync(join(dir,"cert"),"utf8");
  }finally{rmSync(dir,{recursive:true,force:true});}
}
test("private proxy strips unrelated headers and denies unlisted paths before dispatch",async()=>{
  let calls=0;
  const app=await startConnectionProxy({callback:cb,loadCa:async()=>{throw Error("CA_NOT_REQUIRED");}},async(input,res)=>{
    calls++;
    assert.equal(input.route.target,"mcp");
    assert.equal(input.headers.host,host);
    assert.equal(input.headers.cookie,undefined);assert.equal(input.headers.referer,undefined);assert.equal(input.headers["x-forwarded-host"],undefined);
    assert.equal(input.headers.authorization,"Bearer fixture");
    res.writeHead(401);res.end();
  });
  try{
    assert.equal((await call(app.port,asMetadataPath)).status,200);
    for(const path of ["/admin","/realms/master","/realms/mobility-workload/protocol/openid-connect/token","/realms/mobility-connection/protocol/openid-connect/token/introspect"])assert.equal((await call(app.port,path)).status,404);
    assert.equal((await call(app.port,"/mcp",{host:"bad.example"})).status,403);
    assert.equal((await call(app.port,"/mcp",{authorization:"Bearer fixture",cookie:"private",referer:origin,"x-forwarded-host":"bad.example"})).status,401);
    assert.equal(calls,1);
  }finally{await app.close();}
});
test("issuer forwarding requires current pinned TLS and restricted grant before dispatch",async()=>{
  const ca=fixture();let current=ca,loads=0,calls=0;
  const app=await startConnectionProxy({callback:cb,loadCa:async()=>{loads++;return current;}},async(input,res)=>{
    calls++;assert.equal(input.ca,ca);assert.equal(input.headers.host,host);assert.equal(input.headers["x-forwarded-for"],undefined);
    res.writeHead(200);res.end("{}");
  });
  const auth=authorizationPath+"?"+new URLSearchParams({client_id:clientId,response_type:"code",redirect_uri:cb,scope,state:"fixture",resource,code_challenge:"a".repeat(43),code_challenge_method:"S256"});
  const headers={"content-type":"application/x-www-form-urlencoded",authorization:"Basic "+Buffer.from(clientId+":"+"a".repeat(64)).toString("base64")};
  try{
    assert.equal(trustedCa(ca),ca);
    assert.equal((await call(app.port,auth)).status,200);
    assert.equal((await call(app.port,tokenPath,headers,"grant_type=password")).status,400);
    assert.equal((await call(app.port,tokenPath,headers,"grant_type=refresh_token&refresh_token=fixture")).status,200);
    current="not-a-cert";
    assert.equal((await call(app.port,auth)).status,400);
    assert.equal(calls,2);assert.equal(loads,3);
  }finally{await app.close();}
});

test("real TLS authenticates private IP while preserving public HTTP Host, rejecting an unrelated trust anchor",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"mobility-proxy-tls-"));
  try{
    execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","2","-subj","/CN=fixture","-addext","subjectAltName=IP:127.0.0.1","-keyout",join(dir,"key"),"-out",join(dir,"cert")],{stdio:"ignore"});
    const cert=readFileSync(join(dir,"cert"),"utf8"),key=readFileSync(join(dir,"key"),"utf8");
    let received=0;
    const server=createHttpsServer({cert,key},(req,res)=>{received++;res.end(req.headers.host);});
    await new Promise<void>((ok,fail)=>{server.once("error",fail);server.listen(0,"127.0.0.1",()=>{server.off("error",fail);ok();});});
    try{
      const address=server.address();assert.ok(address&&typeof address!=="string");
      const port=address.port;
      function connect(ca:string,fixed:boolean){
        return new Promise<string>((ok,fail)=>{
          const tls=fixed?privateIssuerTls(ca):{ca,rejectUnauthorized:true};
          const req=httpsRequest({hostname:"127.0.0.1",port,headers:{host},agent:false,signal:AbortSignal.timeout(5000),...tls},res=>{
            const chunks:Buffer[]=[];res.on("data",b=>chunks.push(Buffer.from(b)));res.on("error",fail);res.on("end",()=>ok(Buffer.concat(chunks).toString()));
          });req.on("error",fail);req.end();
        });
      }
      await assert.rejects(connect(cert,false),{code:"ERR_TLS_CERT_ALTNAME_INVALID"});
      assert.equal(await connect(cert,true),host);
      await assert.rejects(connect(fixture(),true));
      assert.equal(received,1);
    }finally{const closed=new Promise<void>((ok,fail)=>server.close(e=>e?fail(e):ok()));server.closeAllConnections();await closed;}
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("web referrer policy is scoped to authenticated documents; callbacks and redirects retain no-referrer",()=>{
 for(const p of ["/app","/app/dashboard","/app/clients","/app/opportunities","/app/inventory","/app/finance","/app/users"]){assert.equal(webReferrerPolicy(p,"GET",200,"same-origin"),"same-origin");assert.equal(webReferrerPolicy(p,"GET",403,"same-origin"),"same-origin");assert.equal(webReferrerPolicy(p,"GET",200,"no-referrer"),"no-referrer");}
 for(const p of ["/app/login","/app/callback?code=fixture","/app/logout","/app/dashboard?x=1","/mcp"])assert.equal(webReferrerPolicy(p,"GET",200,"same-origin"),"no-referrer");
 for(const status of [303,401,503])assert.equal(webReferrerPolicy("/app","GET",status,"same-origin"),"no-referrer");
 assert.equal(webReferrerPolicy("/app","POST",200,"same-origin"),"no-referrer");assert.equal(webReferrerPolicy("/app","GET",200,"unsafe-url"),"no-referrer");
});
