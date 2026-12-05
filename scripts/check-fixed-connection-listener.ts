// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Hosted CI only. No live credentials. Exercise the exact fixed-port HTTP listener.
import assert from "node:assert/strict";
import {MobilityResourcePolicy} from "../src/auth/mcp-resource.ts";
import {startMobilityConnectionGateway} from "../src/mcp/oauth-http-lab.ts";
if(process.env.GITHUB_ACTIONS!=="true"||process.env.RUNNER_ENVIRONMENT!=="github-hosted")throw Error("CI_ONLY");
const resource="https://mobility.kairoseth.com/mcp",issuer="https://mobility.kairoseth.com/realms/mobility-connection";
const cfg={resource,issuer,clientId:"mobility-chatgpt",ownerSubject:"fixture-owner",workspaceId:"fixture-workspace"};
const policy=new MobilityResourcePolicy(cfg,{profile:"status",introspect:async()=>({active:false})});
const server=await startMobilityConnectionGateway(policy);
try{
  const host={"host":"mobility.kairoseth.com"};
  assert.equal(server.url.href,"http://127.0.0.1:18083/mcp");
  const metadata=await fetch("http://127.0.0.1:18083/.well-known/oauth-protected-resource/mcp",{headers:host});
  assert.equal(metadata.status,200);
  assert.deepEqual(await metadata.json(),{resource,authorization_servers:[issuer],scopes_supported:["mobility:read"],bearer_methods_supported:["header"]});
  const headers={...host,"content-type":"application/json","accept":"application/json, text/event-stream"};
  const body=JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list"});
  const missing=await fetch(server.url,{method:"POST",headers,body});
  assert.equal(missing.status,401);
  assert.match(missing.headers.get("www-authenticate")??"",/resource_metadata="https:\/\/mobility\.kairoseth\.com\/\.well-known\/oauth-protected-resource\/mcp"/);
  assert.equal((await fetch(server.url,{method:"POST",headers:{...headers,authorization:"Bearer invalid-fixture"},body})).status,401);
  assert.equal((await fetch(server.url,{method:"POST",headers:{...headers,origin:"https://other.example.test"},body})).status,403);
  assert.equal((await fetch(server.url,{method:"POST",headers:{...headers,host:"other.example.test"},body})).status,403);
  assert.equal((await fetch("http://127.0.0.1:18083/admin",{headers:host})).status,404);
  console.log("MOBILITY_FIXED_STATUS_LISTENER_NEGATIVE_CHECKS_OK");
}finally{await server.close();}
