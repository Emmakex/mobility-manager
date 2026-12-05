// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import assert from "node:assert/strict";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StreamableHTTPClientTransport} from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {createIntrospector} from "../src/auth/introspection.ts";
import {createPrivateConnectionIntrospector} from "../src/auth/private-connection-introspection.ts";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {MobilityResourcePolicy,READ_TOOLS,STATUS_TOOL} from "../src/auth/mcp-resource.ts";
import {startMobilityOAuthLab} from "../src/mcp/oauth-http-lab.ts";
if(process.env.GITHUB_ACTIONS!=="true"||process.env.RUNNER_ENVIRONMENT!=="github-hosted")throw Error("CI_ONLY");
try{
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of process.stdin){const b=Buffer.from(chunk);size+=b.length;if(size>32768)throw Error("INPUT_LIMIT");chunks.push(b);}
  const c=JSON.parse(Buffer.concat(chunks).toString("utf8")) as {token:string;endpoint:string;clientId:string;clientSecret:string;issuer:string;resource:string;expectedSubject:string};
  const persistent=process.env.MOBILITY_CONNECTION_PERSISTENT_LAB==="1";
  const introspect=persistent?createPrivateConnectionIntrospector({clientId:c.clientId,clientSecret:c.clientSecret,fixture:true,
    loadCa:()=>readFile(join(process.env.HOME!,".mobility-identity-staging","tls.crt"),"utf8")}):createIntrospector(c);
  const claims=await introspect(c.token) as Record<string,unknown>;
  console.log("MOBILITY_REAL_CLAIMS_CHECKS",JSON.stringify({active:claims.active===true,issuer:claims.iss===c.issuer,subject:claims.sub===c.expectedSubject,client:claims.client_id==="mobility-chatgpt",audience:claims.aud===c.resource||(Array.isArray(claims.aud)&&claims.aud.length===1&&claims.aud[0]===c.resource),scope:claims.scope==="mobility:read",expiry:typeof claims.exp==="number",bearer:claims.token_type===undefined||claims.token_type==="Bearer"}));
  const cfg={resource:c.resource,issuer:c.issuer,clientId:"mobility-chatgpt",ownerSubject:c.expectedSubject,workspaceId:"synthetic-workspace"};
  const policy=new MobilityResourcePolicy(cfg,{introspect});
  const header="Bearer "+c.token;
  assert.equal((await policy.authorize(header,"mobility_get_dashboard")).ok,true);
  assert.equal((await new MobilityResourcePolicy({...cfg,ownerSubject:"unmapped-owner"},{introspect}).authorize(header)).ok,false);
  const write=await policy.authorize(header,"mobility_apply_plan");assert.equal(write.ok,false);if(!write.ok)assert.equal(write.status,403);
  const lab=await startMobilityOAuthLab(policy);
  const client=new Client({name:"mobility-connection-ci",version:"0.1.0"});
  try{
    await client.connect(new StreamableHTTPClientTransport(lab.url,{requestInit:{headers:{authorization:header}}}));
    assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),[...READ_TOOLS].sort());
    const r=await client.callTool({name:"mobility_get_dashboard",arguments:{}});
    assert.notEqual(r.isError,true);assert.equal((r.structuredContent as Record<string,unknown>).source,"synthetic-fixtures");
    console.log("MOBILITY_REAL_OAUTH_MCP_READ_OK");
    if(persistent)console.log("MOBILITY_PRIVATE_INTROSPECTION_MCP_OK");
  }finally{await client.close();await lab.close();}
  if(persistent){
    const statusPolicy=new MobilityResourcePolicy(cfg,{introspect,profile:"status"});
    const statusLab=await startMobilityOAuthLab(statusPolicy);
    const statusClient=new Client({name:"mobility-status-ci",version:"0.1.0"});
    try{
      await statusClient.connect(new StreamableHTTPClientTransport(statusLab.url,{requestInit:{headers:{authorization:header}}}));
      assert.deepEqual((await statusClient.listTools()).tools.map(t=>t.name),[STATUS_TOOL]);
      const r=await statusClient.callTool({name:STATUS_TOOL,arguments:{}});
      assert.deepEqual(r.structuredContent,{service:"kairoseth-mobility-manager",mode:"connection-check",crmEnabled:false,writesEnabled:false});
      for(const name of READ_TOOLS)assert.equal((await statusPolicy.authorize(header,name)).ok,false);
      console.log("MOBILITY_AUTHENTICATED_STATUS_ONLY_OK");
    }finally{await statusClient.close();await statusLab.close();}
  }
}catch{console.error("MOBILITY_REAL_OAUTH_CHECK_FAILED");process.exitCode=1;}
