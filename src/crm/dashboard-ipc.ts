// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Narrow aggregate-only IPC. No Google credentials, record queries or writes in the gateway.
import {createServer,request} from "node:http";
import {z} from "zod";
import {DASHBOARD_LABELS,RECORD_CAPACITY} from "./schema.ts";
import {CrmReadError,type CrmReader} from "./reader.ts";
import {readRecordRoute,recordRoute,parseRecordRoute,parseRecordPage,type RecordKind} from "./record-ipc.ts";
export const DASHBOARD_SOCKET="/run/mobility-crm-dashboard.sock";
const MAX=131072;
const number=z.number().int();
const metric=z.object({label:z.string(),transport:number,automotive:number.nullable(),total:number}).strict();
const finance=z.object({line:z.string(),revenueCents:number,directCostCents:number,directMarginCents:number,overheadCents:number,operatingEstimateCents:number}).strict();
const warnings=["Only formula sentinel presence checked","Snapshot spans multiple requests; concurrent edits may affect consistency","Operating result excludes tax, depreciation and owner remuneration"];
const schema=z.object({source:z.literal("google-sheets"),asOf:z.string().datetime(),actualResultsAvailable:z.literal(true),currency:z.literal("EUR"),taxBasis:z.literal("net-of-VAT"),metrics:z.array(metric).length(DASHBOARD_LABELS.length),financial:z.array(finance).length(4),inventoryCount:z.number().int().min(0).max(RECORD_CAPACITY),capacityPerTab:z.literal(RECORD_CAPACITY),warnings:z.array(z.string()).length(warnings.length)}).strict();
export function parseDashboard(value:unknown){
  const v=schema.parse(value);
  if(!v.metrics.every((m,i)=>m.label===DASHBOARD_LABELS[i])||!v.financial.every((m,i)=>m.line===["Transportes","Automoción","Común","TOTAL"][i])||!v.warnings.every((w,i)=>w===warnings[i]))throw new CrmReadError("DASHBOARD_SCHEMA_INVALID");
  return v;
}
export function createDashboardWorker(read:()=>Promise<unknown>,records?:CrmReader){
  let busy=false;
  return createServer({requestTimeout:10000,maxHeaderSize:4096},(req,res)=>{
    const send=(status:number,value:unknown)=>{if(!res.destroyed&&!res.writableEnded){res.writeHead(status,{"content-type":"application/json","cache-control":"no-store"});res.end(JSON.stringify(value));}};
    if(req.method!=="GET"||!req.url||(req.url!=="/dashboard"&&!records)||req.headers.host!=="mobility-dashboard"||req.headers["transfer-encoding"]!==undefined||Number(req.headers["content-length"]??0)!==0){send(404,{error:"NOT_FOUND"});return;}
    const path=req.url!;
    if(path!=="/dashboard"){try{parseRecordRoute(path);}catch{send(404,{error:"NOT_FOUND"});return;}}
    if(busy){send(503,{error:"BUSY"});return;}
    busy=true;
    void (async()=>{try{const result=path==="/dashboard"?parseDashboard(await read()):await readRecordRoute(records!,path);if(Buffer.byteLength(JSON.stringify(result))>MAX)throw Error();send(200,result);}catch{send(503,{error:"CRM_READ_FAILED"});}finally{busy=false;}})();
  });
}
async function readSocket(path:string,validate:(v:unknown)=>Record<string,unknown>,socketPath=DASHBOARD_SOCKET):Promise<Record<string,unknown>>{
  try{return await new Promise((resolve,reject)=>{
    const req=request({socketPath,path,method:"GET",headers:{host:"mobility-dashboard",connection:"close"}},res=>{
      if(res.statusCode!==200){res.destroy();reject(Error());return;}
      let size=0;const chunks:Buffer[]=[];
      res.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>MAX){res.destroy();reject(Error());return;}chunks.push(chunk);});
      res.on("error",reject);res.on("aborted",()=>reject(Error()));
      res.on("end",()=>{try{resolve(validate(JSON.parse(Buffer.concat(chunks).toString("utf8"))));}catch(e){reject(e);}});
    });
    const timer=setTimeout(()=>req.destroy(Error("IPC_TIMEOUT")),12000);
    req.once("close",()=>clearTimeout(timer));req.once("error",reject);req.end();
  });}catch{throw new CrmReadError("CRM_DASHBOARD_UNAVAILABLE");}
}

export function readDashboardSocket(socketPath=DASHBOARD_SOCKET){return readSocket("/dashboard",parseDashboard,socketPath);}
export function readRecordSocket(type:RecordKind,args:unknown,socketPath=DASHBOARD_SOCKET){
  const path=recordRoute(type,args),checked=parseRecordRoute(path);
  return readSocket(path,v=>parseRecordPage(type,v,checked.args),socketPath);
}
export function createSocketReader(socketPath=DASHBOARD_SOCKET):CrmReader{
  return {dashboard:()=>readDashboardSocket(socketPath),listClients:(p,line)=>readRecordSocket("clients",{offset:p.offset,limit:p.limit,line},socketPath),listOpportunities:(p,line)=>readRecordSocket("opportunities",{offset:p.offset,limit:p.limit,line},socketPath),listInventory:(p,kind)=>readRecordSocket("inventory",{offset:p.offset,limit:p.limit,kind},socketPath)};
}
