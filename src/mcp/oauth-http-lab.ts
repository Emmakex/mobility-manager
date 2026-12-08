// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Loopback-only stateless MCP transport. No live reader or public bind option.
import {createServer,type IncomingMessage,type ServerResponse} from "node:http";
import {StreamableHTTPServerTransport} from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {createSyntheticServer,createReaderServer} from "./server.ts";
import {createStatusServer} from "./status-server.ts";
import type {CrmReader} from "../crm/reader.ts";
import type {MobilityResourcePolicy} from "../auth/mcp-resource.ts";
const MAX_BODY=65536;
const methods=new Set(["initialize","notifications/initialized","ping","tools/list","tools/call"]);
function record(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==="object"&&!Array.isArray(v);}
function send(res:ServerResponse,status:number,value:unknown){res.writeHead(status,{"content-type":"application/json","cache-control":"no-store"});res.end(JSON.stringify(value));}
async function parse(req:IncomingMessage){
  const chunks:Buffer[]=[];let size=0;
  for await(const part of req){const b=Buffer.isBuffer(part)?part:Buffer.from(part);size+=b.length;if(size>MAX_BODY)throw Error("BODY_LIMIT");chunks.push(b);}
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks))) as unknown;
}
async function startProtectedHttp(policy:MobilityResourcePolicy,deployment:boolean,readDashboard?:()=>Promise<Record<string,unknown>>,records?:CrmReader){
  if((policy.profile==="records")!==Boolean(records))throw Error("INVALID_RECORDS_PROFILE");
  if((policy.profile==="dashboard")!==Boolean(readDashboard))throw Error("INVALID_DASHBOARD_PROFILE");
  if(deployment&&((policy.profile!=="status"&&policy.profile!=="dashboard"&&policy.profile!=="records")||policy.metadata().resource!=="https://mobility.kairoseth.com/mcp"||
    policy.metadata().authorization_servers[0]!=="https://mobility.kairoseth.com/realms/mobility-connection"))throw Error("INVALID_CONNECTION_DEPLOYMENT_PROFILE");
  let host=deployment?"mobility.kairoseth.com":"",inFlight=0;
  const path=new URL(policy.metadataUrl).pathname;
  const server=createServer({requestTimeout:10000,maxHeaderSize:32768},(req,res)=>{
    if(req.socket.remoteAddress!=="127.0.0.1"||req.headers.host!==host||req.headers.origin!==undefined){send(res,403,{error:"Forbidden"});return;}
    if(req.method==="GET"&&req.url===path){send(res,200,policy.metadata());return;}
    if(req.url!=="/mcp"){send(res,404,{error:"Not found"});return;}
    if(inFlight>=8){send(res,503,{error:"Busy"});return;}
    inFlight++;
    void (async()=>{
      try{
        const count=req.rawHeaders.filter((v,i)=>i%2===0&&v.toLowerCase()==="authorization").length;
        if(count>1){send(res,400,{error:"Invalid authorization header"});return;}
        const deny=(r:{status:number;challenge?:string})=>{
          if(r.challenge)res.setHeader("www-authenticate",r.challenge);
          send(res,r.status,{error:r.status===503?"Authorization unavailable":r.status===401?"Unauthorized":"Forbidden"});
        };
        if(!req.headers.authorization){
          const a=await policy.authorize(undefined);if(!a.ok)deny(a);else send(res,401,{error:"Unauthorized"});return;
        }
        if(req.method!=="POST"){res.setHeader("allow","POST");send(res,405,{error:"Method not allowed"});return;}
        if(!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"]??"")){send(res,415,{error:"JSON required"});return;}
        if(Number(req.headers["content-length"]??0)>MAX_BODY){send(res,413,{error:"Payload too large"});return;}
        let msg:unknown;
        try{msg=await parse(req);}catch{if(!res.destroyed)send(res,400,{error:"Invalid request body"});return;}
        // No batches, arbitrary methods, sessions or mutation tools.
        if(!record(msg)||msg.jsonrpc!=="2.0"||typeof msg.method!=="string"||!methods.has(msg.method)){
          send(res,400,{error:"Unsupported request"});return;
        }
        let tool:string|undefined;
        if(msg.method==="tools/call"){
          if(!record(msg.params)||typeof msg.params.name!=="string"){send(res,400,{error:"Invalid tool call"});return;}
          tool=msg.params.name;
        }
        const auth=await policy.authorize(req.headers.authorization,tool);
        if(!auth.ok){deny(auth);return;}
        const mcp=policy.profile==="records"?createReaderServer(records!,true):policy.profile==="dashboard"?createStatusServer(readDashboard):policy.profile==="status"?createStatusServer():createSyntheticServer();
        const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
        const close=()=>{void mcp.close().catch(()=>{});};
        res.once("close",close);
        try{await mcp.connect(transport);await transport.handleRequest(req,res,msg);}
        catch{if(!res.headersSent&&!res.destroyed)send(res,500,{error:"Lab request failed"});else if(!res.writableEnded)res.end();close();}
      }catch{if(!res.headersSent&&!res.destroyed)send(res,500,{error:"Lab request failed"});else if(!res.writableEnded)res.end();}
      finally{inFlight--;}
    })();
  });
  server.headersTimeout=5000;
  await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(deployment?18083:0,"127.0.0.1",()=>{server.off("error",reject);resolve();});});
  const address=server.address();if(!address||typeof address==="string")throw Error("LAB_BIND_FAILED");
  const local="127.0.0.1:"+address.port;
  if(!deployment)host=local;
  return {url:new URL("http://"+local+"/mcp"),metadataUrl:new URL("http://"+local+path),
    close:async()=>{await new Promise<void>((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeAllConnections();});}};
}

export function startMobilityOAuthLab(policy:MobilityResourcePolicy,readDashboard?:()=>Promise<Record<string,unknown>>,records?:CrmReader){return startProtectedHttp(policy,false,readDashboard,records);}
// Fixed private port and canonical Host. This entrypoint cannot select business tools.
export async function startMobilityConnectionGateway(policy:MobilityResourcePolicy){if(policy.profile!=="status")throw Error("INVALID_CONNECTION_DEPLOYMENT_PROFILE");return startProtectedHttp(policy,true);}
export async function startMobilityDashboardGateway(policy:MobilityResourcePolicy,reader:()=>Promise<Record<string,unknown>>){if(policy.profile!=="dashboard")throw Error("INVALID_DASHBOARD_PROFILE");return startProtectedHttp(policy,true,reader);}

export async function startMobilityRecordsGateway(policy:MobilityResourcePolicy,reader:CrmReader){if(policy.profile!=="records")throw Error("INVALID_RECORDS_PROFILE");return startProtectedHttp(policy,true,undefined,reader);}
