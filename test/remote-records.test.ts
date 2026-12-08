import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createDashboardWorker,createSocketReader} from "../src/crm/dashboard-ipc.ts";
import {recordRoute,parseRecordRoute,parseRecordPage} from "../src/crm/record-ipc.ts";
import type {CrmReader} from "../src/crm/reader.ts";
import {MobilityResourcePolicy,READ_TOOLS,STATUS_TOOL} from "../src/auth/mcp-resource.ts";
import {startMobilityOAuthLab} from "../src/mcp/oauth-http-lab.ts";
const asOf="2026-01-01T00:00:00.000Z";
const page=(rows:Record<string,unknown>[])=>({source:"google-sheets",asOf,rows,total:rows.length,nextOffset:null});
const client={id:"CLI-1",name:"Synthetic test client",line:"Ambas",state:"Activo"};
const opportunity={id:"OPP-1",clientId:"CLI-1",line:"Transportes",stage:"Identificada",expectedCents:10000};
const inventory={id:"STK-1",kind:"Furgoneta",state:"Disponible",askingCents:1000000};
const reader:CrmReader={dashboard:()=>{throw Error("not used");},listClients:()=>page([client]),listOpportunities:()=>page([opportunity]),listInventory:()=>page([inventory])};
test("record routes reject arbitrary paths, unbounded pagination, extra or duplicate parameters",()=>{
  const path=recordRoute("clients",{offset:0,limit:20,line:"Automoción"});
  assert.deepEqual(parseRecordRoute(path),{type:"clients",args:{offset:0,limit:20,line:"Automoción"}});
  for(const p of ["/admin","/clients?offset=0&limit=51","/clients?offset=0&limit=1&limit=1","/clients?offset=0&limit=1&query=foo","/inventory?offset=0&limit=1&line=Transportes","/clients?offset=00&limit=1"])assert.throws(()=>parseRecordRoute(p));
});
test("record projections reject contacts, invalid filters, inconsistent pages and synthetic data",()=>{
  const args={offset:0,limit:1,line:"Transportes"};
  assert.deepEqual(parseRecordPage("clients",page([client]),args),page([client]));
  assert.throws(()=>parseRecordPage("clients",page([{...client,email:"fixture@example.invalid"}]),args));
  assert.throws(()=>parseRecordPage("clients",page([{...client,line:"Automoción"}]),args));
  assert.throws(()=>parseRecordPage("clients",{...page([client]),total:2},args));
  assert.throws(()=>parseRecordPage("clients",{...page([client]),source:"synthetic-fixtures"},args));
});
test("record worker is gated; enabled socket reads all three bounded projections",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"mobility-records-")),path=join(dir,"read.sock");
  try{
    for(const enabled of [false,true]){
      const server=createDashboardWorker(async()=>{throw Error("not used");},enabled?reader:undefined);
      try{
        await new Promise<void>((ok,fail)=>{server.once("error",fail);server.listen(path,ok);});
        const clientReader=createSocketReader(path);
        if(!enabled)await assert.rejects(async()=>clientReader.listClients({offset:0,limit:1}));
        else{
          assert.deepEqual(await clientReader.listClients({offset:0,limit:1}),page([client]));
          assert.deepEqual(await clientReader.listOpportunities({offset:0,limit:1},"Transportes"),page([opportunity]));
          assert.deepEqual(await clientReader.listInventory({offset:0,limit:1},"Furgoneta"),page([inventory]));
        }
      }finally{await new Promise<void>(ok=>server.close(()=>ok()));}
    }
  }finally{await rm(dir,{recursive:true,force:true});}
});
test("records MCP profile lists exactly eight read/calculation tools, denies mutation and checks auth",async()=>{
  const config={resource:"https://mobility.kairoseth.com/mcp",issuer:"https://mobility.kairoseth.com/realms/mobility-connection",clientId:"mobility-chatgpt",ownerSubject:"fixture-owner",workspaceId:"fixture"};
  const policy=new MobilityResourcePolicy(config,{profile:"records",introspect:async t=>({active:t==="valid",iss:config.issuer,sub:config.ownerSubject,client_id:config.clientId,aud:config.resource,exp:Math.floor(Date.now()/1000)+60,scope:"mobility:read"})});
  const app=await startMobilityOAuthLab(policy,undefined,reader);
  const rpc=async(method:string,params:Record<string,unknown>,token?:string)=>fetch(app.url,{method:"POST",headers:{"content-type":"application/json",accept:"application/json, text/event-stream",...(token?{authorization:"Bearer "+token}:{})},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});
  try{
    const list=await rpc("tools/list",{},"valid");assert.equal(list.status,200);
    const listed=await list.json() as {result:{tools:{name:string;_meta?:{securitySchemes:unknown}}[]}};
    assert.deepEqual(listed.result.tools.map(t=>t.name).sort(),[STATUS_TOOL,...READ_TOOLS].sort());
    for(const tool of listed.result.tools)assert.deepEqual(tool._meta?.securitySchemes,[{type:"oauth2",scopes:["mobility:read"]}]);
    for(const [name,expected] of [["crm_list_clients",client],["crm_list_opportunities",opportunity],["vehicle_list_inventory",inventory]] as const){
      const params={name,arguments:{offset:0,limit:1}};
      assert.equal((await rpc("tools/call",params)).status,401);
      const response=await rpc("tools/call",params,"valid");assert.equal(response.status,200);
      const result=await response.json() as {result:{structuredContent:unknown}};
      assert.deepEqual(result.result.structuredContent,page([expected]));
    }
    const estimate=await rpc("tools/call",{name:"transport_calculate_quote",arguments:{directCostCents:10000,allocatedOverheadCents:0,targetMarginBps:2000}},"valid");
    assert.equal(estimate.status,200);const calculated=await estimate.json() as {result:{isError?:boolean;structuredContent?:unknown}};assert.ok(calculated.result.structuredContent&&!calculated.result.isError);
    assert.equal((await rpc("tools/call",{name:"mobility_apply_plan",arguments:{}},"valid")).status,403);
  }finally{await app.close();}
});
