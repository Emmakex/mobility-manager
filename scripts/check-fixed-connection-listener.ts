// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Hosted CI only. No live credentials. Exercise the exact fixed-port HTTP listener.
import assert from "node:assert/strict";
import {request} from "node:http";
import {MobilityResourcePolicy} from "../src/auth/mcp-resource.ts";
import {startMobilityConnectionGateway} from "../src/mcp/oauth-http-lab.ts";
if(process.env.GITHUB_ACTIONS!=="true"||process.env.RUNNER_ENVIRONMENT!=="github-hosted")throw Error("CI_ONLY");
const resource="https://mobility.kairoseth.com/mcp",issuer="https://mobility.kairoseth.com/realms/mobility-connection";
const cfg={resource,issuer,clientId:"mobility-chatgpt",ownerSubject:"fixture-owner",workspaceId:"fixture-workspace"};
const policy=new MobilityResourcePolicy(cfg,{profile:"status",introspect:async()=>({active:false})});
// Explicit HTTP Host header, not Fetch's restricted header behavior.
// Fixed loopback endpoint, no redirects and no network fallback.
function call(path:string,headers:Record<string,string>,body?:string){
  return new Promise<{status:number;challenge:string;body:string}>((resolve,reject)=>{
    const req=request({hostname:"127.0.0.1",port:18083,path,method:body===undefined?"GET":"POST",
      agent:false,headers:{...headers,...(body===undefined?{}:{"content-length":String(Buffer.byteLength(body))})},
      signal:AbortSignal.timeout(5000)},res=>{
      const chunks:Buffer[]=[];let size=0;
      res.on("data",chunk=>{const b=Buffer.from(chunk);size+=b.length;if(size>65536){res.destroy();reject(Error("RESPONSE_LIMIT"));}else chunks.push(b);});
      res.on("error",reject);res.on("aborted",()=>reject(Error("RESPONSE_ABORTED")));
      res.on("end",()=>resolve({status:res.statusCode??0,challenge:String(res.headers["www-authenticate"]??""),body:Buffer.concat(chunks).toString("utf8")}));
    });
    req.on("error",reject);req.end(body);
  });
}
const server=await startMobilityConnectionGateway(policy);
try{
  const host={"host":"mobility.kairoseth.com"};
  assert.equal(server.url.href,"http://127.0.0.1:18083/mcp");
  const metadata=await call("/.well-known/oauth-protected-resource/mcp",host);
  assert.equal(metadata.status,200);
  assert.deepEqual(JSON.parse(metadata.body),{resource,authorization_servers:[issuer],scopes_supported:["mobility:read"],bearer_methods_supported:["header"]});
  const headers={...host,"content-type":"application/json","accept":"application/json, text/event-stream"};
  const body=JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list"});
  const missing=await call("/mcp",headers,body);
  assert.equal(missing.status,401);
  assert.match(missing.challenge,/resource_metadata="https:\/\/mobility\.kairoseth\.com\/\.well-known\/oauth-protected-resource\/mcp"/);
  assert.equal((await call("/mcp",{...headers,authorization:"Bearer invalid-fixture"},body)).status,401);
  assert.equal((await call("/mcp",{...headers,origin:"https://other.example.test"},body)).status,403);
  assert.equal((await call("/mcp",{...headers,host:"other.example.test"},body)).status,403);
  assert.equal((await call("/.well-known/oauth-protected-resource/mcp",{host:"127.0.0.1:18083"})).status,403);
  assert.equal((await call("/admin",host)).status,404);
  console.log("MOBILITY_FIXED_STATUS_LISTENER_NEGATIVE_CHECKS_OK");
}finally{await server.close();}
