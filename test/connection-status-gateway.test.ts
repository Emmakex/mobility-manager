import test from "node:test";
import assert from "node:assert/strict";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StreamableHTTPClientTransport} from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {MobilityResourcePolicy,READ_TOOLS,STATUS_TOOL} from "../src/auth/mcp-resource.ts";
import {startMobilityOAuthLab,startMobilityConnectionGateway} from "../src/mcp/oauth-http-lab.ts";
import {parseConnectionConfig} from "../src/runtime/connection-gateway.ts";
const cfg={resource:"https://mobility.example.test/mcp",issuer:"https://identity.example.test/realms/mobility-connection",clientId:"mobility-chatgpt",ownerSubject:"fixture-owner",workspaceId:"fixture-workspace"};
const now=1700000000000;
const claims={active:true,iss:cfg.issuer,sub:cfg.ownerSubject,client_id:cfg.clientId,aud:cfg.resource,exp:now/1000+60,scope:"mobility:read",token_type:"Bearer"};
const bearer="Bearer fixture-token";
const rpc=(url:URL,name:string,token?:string)=>fetch(url,{method:"POST",headers:{"content-type":"application/json",accept:"application/json, text/event-stream",...(token?{authorization:token}:{})},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:{}}})});
test("status-only profile lists one harmless OAuth tool and denies every business tool",async()=>{
  let active=true;
  const p=new MobilityResourcePolicy(cfg,{introspect:async t=>({...claims,active:active&&t==="fixture-token"}),now:()=>now,profile:"status"});
  const lab=await startMobilityOAuthLab(p);
  const client=new Client({name:"status-ci",version:"0.1.0"});
  try{
    await client.connect(new StreamableHTTPClientTransport(lab.url,{requestInit:{headers:{authorization:bearer}}}));
    const tools=(await client.listTools()).tools;
    assert.deepEqual(tools.map(t=>t.name),[STATUS_TOOL]);
    assert.deepEqual(tools[0]._meta?.securitySchemes,[{type:"oauth2",scopes:["mobility:read"]}]);
    const r=await client.callTool({name:STATUS_TOOL,arguments:{}});
    assert.deepEqual(r.structuredContent,{service:"kairoseth-mobility-manager",mode:"connection-check",crmEnabled:false,writesEnabled:false});
    for(const name of [...READ_TOOLS,"mobility_apply_plan"])assert.equal((await rpc(lab.url,name,bearer)).status,403);
    assert.equal((await rpc(lab.url,STATUS_TOOL)).status,401);
    active=false;assert.equal((await rpc(lab.url,STATUS_TOOL,bearer)).status,401);
  }finally{await client.close();await lab.close();}
});
test("fixed deployment listener refuses fixture resource and business profile before binding",async()=>{
  await assert.rejects(startMobilityConnectionGateway(new MobilityResourcePolicy(cfg,{introspect:async()=>claims,profile:"status"})),/INVALID_CONNECTION_DEPLOYMENT_PROFILE/);
  const publicCfg={...cfg,resource:"https://mobility.kairoseth.com/mcp",issuer:"https://mobility.kairoseth.com/realms/mobility-connection"};
  await assert.rejects(startMobilityConnectionGateway(new MobilityResourcePolicy(publicCfg,{introspect:async()=>claims})),/INVALID_CONNECTION_DEPLOYMENT_PROFILE/);
});
test("deployment config is exact and excludes admin, Google, and RP credentials",()=>{
  const valid={resource:"https://mobility.kairoseth.com/mcp",issuer:"https://mobility.kairoseth.com/realms/mobility-connection",clientId:"https://mobility.kairoseth.com/mcp",clientSecret:"a".repeat(64),ownerSubject:"123e4567-e89b-42d3-a456-426614174000",workspaceId:"mobility-owner",profile:"status"};
  assert.deepEqual(parseConnectionConfig(JSON.stringify(valid)),valid);
  for(const patch of [{profile:"read"},{profile:"dashboard"},{rpSecret:"fixture"},{adminPassword:"fixture"},{workbookId:"fixture"},{issuer:"https://other.example.test/realms/mobility-connection"},{ownerSubject:"other"}])assert.throws(()=>parseConnectionConfig(JSON.stringify({...valid,...patch})));
});
