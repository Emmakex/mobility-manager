import test from "node:test";
import assert from "node:assert/strict";
import {MobilityResourcePolicy,READ_TOOLS} from "../src/auth/mcp-resource.ts";
import {createIntrospector} from "../src/auth/introspection.ts";
import {startMobilityOAuthLab} from "../src/mcp/oauth-http-lab.ts";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StreamableHTTPClientTransport} from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const cfg={resource:"https://mobility.example.test/mcp",issuer:"https://identity.example.test/realms/mobility-connection",clientId:"mobility-chatgpt",ownerSubject:"owner-fixture",workspaceId:"workspace-fixture"};
const now=1700000000000;
const valid={active:true,iss:cfg.issuer,sub:cfg.ownerSubject,client_id:cfg.clientId,aud:cfg.resource,exp:now/1000+60,scope:"mobility:read",token_type:"Bearer"};
const bearer="Bearer fixture-token";
const policy=(claims:unknown=valid)=>new MobilityResourcePolicy(cfg,{introspect:async()=>claims,now:()=>now});
test("metadata and missing token challenge bind the exact resource",async()=>{
  const p=policy();assert.deepEqual(p.metadata(),{resource:cfg.resource,authorization_servers:[cfg.issuer],scopes_supported:["mobility:read"],bearer_methods_supported:["header"]});
  const denial=await p.authorize(undefined);assert.equal(denial.ok,false);
  if(!denial.ok){assert.equal(denial.status,401);assert.match(denial.challenge??"",/resource_metadata="https:\/\/mobility\.example\.test\/\.well-known\/oauth-protected-resource\/mcp"/);}
  assert.deepEqual(await p.authorize(bearer,"mobility_get_dashboard"),{ok:true,actorId:cfg.ownerSubject,workspaceId:cfg.workspaceId});
});
test("reject inactive, cross-product, wrong audience/client/owner, expired and future token",async()=>{
  for(const claims of [{...valid,active:false},{...valid,iss:"https://social.example.test/realms/social"},{...valid,aud:"mobility-google-wif"},
    {...valid,aud:[cfg.resource,"https://other.example.test"]},{...valid,client_id:"social-chatgpt"},{...valid,sub:"other-owner"},
    {...valid,exp:now/1000},{...valid,nbf:now/1000+1},{...valid,token_type:"Refresh"},null]){
    const r=await policy(claims).authorize(bearer);assert.ok(!r.ok);if(!r.ok)assert.equal(r.status,401);
  }
  assert.throws(()=>new MobilityResourcePolicy({...cfg,issuer:"https://identity.example.test/realms/mobility-workload"},{introspect:async()=>valid}));
});
test("scope and allowlist forbid writes, unknown tools and broader grants",async()=>{
  for(const scope of ["","mobility:write","mobility:read mobility:write","social:read","mobility:read mobility:read"]){
    const r=await policy({...valid,scope}).authorize(bearer,"mobility_get_dashboard");assert.ok(!r.ok);if(!r.ok)assert.equal(r.status,403);
  }
  for(const name of ["crm_plan_upsert_client","mobility_apply_plan","constructor","__proto__"]){
    const r=await policy().authorize(bearer,name);assert.ok(!r.ok);if(!r.ok)assert.equal(r.status,403);
  }
  for(const name of READ_TOOLS)assert.equal((await policy().authorize(bearer,name)).ok,true);
});
test("introspection failure closes access; malformed bearer never calls provider",async()=>{
  let calls=0;
  const p=new MobilityResourcePolicy(cfg,{introspect:async()=>{calls++;throw Error("private provider error");},now:()=>now});
  assert.equal((await p.authorize("Basic fixture")).ok,false);assert.equal(calls,0);
  assert.deepEqual(await p.authorize(bearer),{ok:false,status:503});assert.equal(calls,1);
});
test("introspection sends fixed form over HTTPS without redirects and rejects invalid response",async()=>{
  const c={endpoint:cfg.issuer+"/introspect",clientId:"fixture-resource",clientSecret:"fixture secret"};
  const i=createIntrospector(c,async(url,init)=>{
    assert.equal(url,c.endpoint);assert.equal(init?.method,"POST");assert.equal(init?.redirect,"error");
    assert.equal(new Headers(init?.headers).get("authorization"),"Basic "+Buffer.from("fixture-resource:fixture+secret").toString("base64"));
    assert.equal(new URLSearchParams(String(init?.body)).get("token"),"fixture-token");return Response.json(valid);
  });
  assert.deepEqual(await i("fixture-token"),valid);
  for(const response of [()=>new Response("bad",{status:500}),()=>Response.json({active:"true"}),()=>Response.json({active:true,padding:"x".repeat(40000)})]){
    const f=createIntrospector(c,async()=>response());await assert.rejects(f("fixture-token"),/INTROSPECTION_UNAVAILABLE/);
  }
  assert.throws(()=>createIntrospector({...c,endpoint:"http://identity.example.test/introspect"}));
});
const rpc=(url:URL,msg:unknown,token?:string)=>fetch(url,{method:"POST",headers:{"content-type":"application/json",accept:"application/json, text/event-stream",...(token?{authorization:token}:{})},body:JSON.stringify(msg)});
const call=(name:string,args:unknown={})=>({jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}});
test("HTTP discovery and official SDK client expose only seven synthetic tools; revocation blocks next call",async()=>{
  let active=true;
  const p=new MobilityResourcePolicy(cfg,{introspect:async t=>({...valid,active:active&&t==="fixture-token"}),now:()=>now});
  const lab=await startMobilityOAuthLab(p);
  const client=new Client({name:"mobility-test-client",version:"0.1.0"});
  try{
    assert.equal((await fetch(lab.metadataUrl)).status,200);
    const denied=await rpc(lab.url,{jsonrpc:"2.0",id:1,method:"tools/list"});assert.equal(denied.status,401);
    await client.connect(new StreamableHTTPClientTransport(lab.url,{requestInit:{headers:{authorization:bearer}}}));
    const tools=(await client.listTools()).tools;
    assert.deepEqual(tools.map(t=>t.name).sort(),[...READ_TOOLS].sort());
    const r=await client.callTool({name:"mobility_get_dashboard",arguments:{}});
    assert.notEqual(r.isError,true);assert.equal((r.structuredContent as Record<string,unknown>).source,"synthetic-fixtures");
    active=false;assert.equal((await rpc(lab.url,call("mobility_get_dashboard"),bearer)).status,401);
  }finally{await client.close();await lab.close();}
});
test("HTTP rejects batch, write, browser origin and malformed headers before execution",async()=>{
  const lab=await startMobilityOAuthLab(policy());
  try{
    assert.equal((await rpc(lab.url,[call("mobility_get_dashboard")],bearer)).status,400);
    assert.equal((await rpc(lab.url,call("mobility_apply_plan"),bearer)).status,403);
    assert.equal((await rpc(lab.url,call("mobility_get_dashboard"),"Basic fixture")).status,401);
    assert.equal((await fetch(lab.metadataUrl,{headers:{origin:"https://evil.example.test"}})).status,403);
    assert.equal((await fetch(lab.url,{headers:{authorization:bearer}})).status,405);
    assert.equal((await rpc(lab.url,call("mobility_get_dashboard",{padding:"x".repeat(70000)}),bearer)).status,413);
  }finally{await lab.close();}
});
