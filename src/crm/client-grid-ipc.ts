// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Internal writer-only grid socket. Never attach this endpoint to web or MCP.
import {createServer,request} from "node:http";
import {z} from "zod";
import {clientGridSnapshot} from "./client-cell-write.ts";
const HOST="mobility-client-grid",PATH="/grid",MAX=4_000_000;
export const CLIENT_GRID_SOCKET="/run/mobility-client-grid.sock";
const workbook=z.string().regex(/^[A-Za-z0-9_-]{20,150}$/);
const cell=z.union([z.string().max(50000),z.number().finite(),z.boolean(),z.null()]);
const schema=z.object({source:z.literal("google-sheets"),asOf:z.string().datetime(),rowCount:z.literal(1000),rows:z.array(z.array(cell).length(11)).length(1000)}).strict();
function checked(raw:unknown){const grid=schema.parse(raw);clientGridSnapshot(grid);return grid;}
export function createClientGridWorker(o:{workbookId:string;readGrid:()=>Promise<unknown>}){
 const id=workbook.parse(o.workbookId);
 let busy=false;
 const server=createServer({requestTimeout:5000,maxHeaderSize:4096},(req,res)=>{
  const send=(status:number,value:unknown)=>{
   if(res.destroyed||res.writableEnded)return;
   const body=JSON.stringify(value);
   if(Buffer.byteLength(body)>MAX)throw Error("GRID_LIMIT");
   res.writeHead(status,{"content-type":"application/json","cache-control":"no-store",connection:"close"});res.end(body);
  };
  if(req.socket.remoteAddress!==undefined||req.method!=="GET"||req.url!==PATH||req.headers.host!==HOST||req.headers.authorization!==undefined||req.headers.cookie!==undefined||req.headers["transfer-encoding"]!==undefined||Number(req.headers["content-length"]??0)!==0){send(404,{error:"NOT_FOUND"});return;}
  if(busy){send(503,{error:"BUSY"});return;}
  busy=true;
  void(async()=>{try{send(200,{workbookId:id,grid:checked(await o.readGrid())});}catch{send(503,{error:"GRID_UNAVAILABLE"});}finally{busy=false;}})();
 });
 server.headersTimeout=5000;
 return server;
}
export function createClientGridReader(o:{workbookId:string;socketPath?:string}){
 const id=workbook.parse(o.workbookId),socketPath=o.socketPath??CLIENT_GRID_SOCKET;
 if(!socketPath.startsWith("/")||socketPath.includes("\0"))throw Error("GRID_SOCKET_INVALID");
 return async()=>{
  try{
   const raw=await new Promise<unknown>((resolve,reject)=>{
    const req=request({socketPath,path:PATH,method:"GET",headers:{host:HOST,connection:"close"}},res=>{
     if(res.statusCode!==200||res.headers["content-type"]!=="application/json"){res.destroy();reject(Error());return;}
     const chunks:Buffer[]=[];let size=0;
     res.on("data",(c:Buffer)=>{size+=c.length;if(size>MAX){res.destroy();reject(Error());return;}chunks.push(c);});
     res.on("error",reject);res.on("aborted",()=>reject(Error()));
     res.on("end",()=>{try{resolve(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks))));}catch(e){reject(e);}});
    });
    const timer=setTimeout(()=>req.destroy(Error()),25000);
    req.once("close",()=>clearTimeout(timer));req.once("error",reject);req.end();
   });
   const result=z.object({workbookId:z.literal(id),grid:z.unknown()}).strict().parse(raw);
   return checked(result.grid);
  }catch{throw Error("CLIENT_GRID_UNAVAILABLE");}
 };
}
