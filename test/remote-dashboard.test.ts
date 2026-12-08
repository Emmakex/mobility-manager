import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,writeFile,symlink,chmod} from "node:fs/promises";
import {dashboardEnabled} from "../src/runtime/connection-gateway.ts";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DASHBOARD_LABELS,RECORD_CAPACITY} from "../src/crm/schema.ts";
import {createDashboardWorker,parseDashboard,readDashboardSocket} from "../src/crm/dashboard-ipc.ts";
import {MobilityResourcePolicy} from "../src/auth/mcp-resource.ts";
import {startMobilityOAuthLab} from "../src/mcp/oauth-http-lab.ts";
const fixture=()=>({source:"google-sheets",asOf:"2026-01-01T00:00:00.000Z",actualResultsAvailable:true,currency:"EUR",taxBasis:"net-of-VAT",metrics:DASHBOARD_LABELS.map(label=>({label,transport:0,automotive:0,total:0})),financial:["Transportes","Automoción","Común","TOTAL"].map(line=>({line,revenueCents:0,directCostCents:0,directMarginCents:0,overheadCents:0,operatingEstimateCents:0})),inventoryCount:0,capacityPerTab:RECORD_CAPACITY,warnings:["Only formula sentinel presence checked","Snapshot spans multiple requests; concurrent edits may affect consistency","Operating result excludes tax, depreciation and owner remuneration"]});
test("dashboard projection rejects personal fields and synthetic source",()=>{
  assert.deepEqual(parseDashboard(fixture()),fixture());
  assert.throws(()=>parseDashboard({...fixture(),clients:[{name:"fixture"}]}));
  assert.throws(()=>parseDashboard({...fixture(),source:"synthetic"}));
  const bad=fixture();bad.metrics[0].label="untrusted label";assert.throws(()=>parseDashboard(bad));
});
test("private IPC returns only validated aggregates and fails closed on outage",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"mobility-dashboard-")),path=join(dir,"read.sock");
  const server=createDashboardWorker(async()=>fixture());
  try{
    await new Promise<void>((ok,fail)=>{server.once("error",fail);server.listen(path,ok);});
    assert.deepEqual(await readDashboardSocket(path),fixture());
  }finally{await new Promise<void>(ok=>server.close(()=>ok()));await rm(dir,{recursive:true,force:true});}
  await assert.rejects(readDashboardSocket(path),/CRM read unavailable/);
});
test("authenticated dashboard profile exposes only status and dashboard",async()=>{
  const config={resource:"https://mobility.kairoseth.com/mcp",issuer:"https://mobility.kairoseth.com/realms/mobility-connection",clientId:"mobility-chatgpt",ownerSubject:"fixture-owner",workspaceId:"fixture"};
  const policy=new MobilityResourcePolicy(config,{profile:"dashboard",introspect:async token=>({active:token==="valid",iss:config.issuer,sub:config.ownerSubject,client_id:config.clientId,aud:config.resource,exp:Math.floor(Date.now()/1000)+60,scope:"mobility:read"})});
  let calls=0;
  const app=await startMobilityOAuthLab(policy,async()=>{calls++;return fixture();});
  const rpc=async(method:string,params?:Record<string,unknown>,token?:string)=>fetch(app.url,{method:"POST",headers:{"content-type":"application/json",accept:"application/json, text/event-stream",...(token?{authorization:"Bearer "+token}:{})},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});
  try{
    const anon=await rpc("tools/call",{name:"mobility_get_dashboard",arguments:{}});assert.equal(anon.status,401);
    const denied=await rpc("tools/call",{name:"crm_list_clients",arguments:{}},"valid");assert.equal(denied.status,403);
    const write=await rpc("tools/call",{name:"mobility_apply_plan",arguments:{}},"valid");assert.equal(write.status,403);
    assert.equal(calls,0);
    const list=await rpc("tools/list",{},"valid");assert.equal(list.status,200);
    const listed=await list.json() as {result:{tools:{name:string}[]}};assert.deepEqual(listed.result.tools.map(t=>t.name).sort(),["mobility_get_dashboard","mobility_get_status"]);
    const good=await rpc("tools/call",{name:"mobility_get_dashboard",arguments:{}},"valid");assert.equal(good.status,200);
    const result=await good.json() as {result:{structuredContent:unknown}};assert.deepEqual(result.result.structuredContent,fixture());assert.equal(calls,1);
  }finally{await app.close();}
});

test("dashboard switch is absent by default and rejects unsafe file custody",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"mobility-dashboard-switch-")),path=join(dir,"dashboard.enabled");
  try{
    assert.equal(await dashboardEnabled(path),false);
    await writeFile(path,"dashboard-read\n",{mode:0o644});
    await assert.rejects(dashboardEnabled(path),/INVALID_DASHBOARD_SWITCH/);
    await chmod(path,0o444);
    if(process.getuid?.()===0&&process.getgid?.()===0)assert.equal(await dashboardEnabled(path),true);
    else await assert.rejects(dashboardEnabled(path),/INVALID_DASHBOARD_SWITCH/);
    await symlink(path,join(dir,"alias"));
    await assert.rejects(dashboardEnabled(join(dir,"alias")),/INVALID_DASHBOARD_SWITCH/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
