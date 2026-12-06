// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import {createServer} from "node:http";
import {dashboardCss,isDemoPath,renderDemoDashboard} from "./demo-dashboard.ts";
import {buildCalculatorAssets} from "./calculator-assets.ts";
export async function startDemoUi(port=0){
 if(!Number.isInteger(port)||port<0||port>65535)throw new RangeError("invalid port");
 const assets=buildCalculatorAssets();
 const server=createServer({requestTimeout:5000,maxHeaderSize:8192},(req,res)=>{
   const headers={"Content-Security-Policy":"default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'","X-Content-Type-Options":"nosniff","Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow"};
   function send(status:number,type:string,body:string){res.writeHead(status,{...headers,"Content-Type":type+"; charset=utf-8"});res.end(body);}
   const address=server.address();
   if(!address||typeof address==="string"||req.socket.remoteAddress!=="127.0.0.1"||req.headers.host!=="127.0.0.1:"+address.port){send(403,"text/plain","Solo laboratorio local");return;}
   if(req.method!=="GET"){res.setHeader("Allow","GET");send(405,"text/plain","Método no permitido");return;}
   if(req.url==="/dashboard.css"){send(200,"text/css",dashboardCss);return;}
   if(req.url&&Object.hasOwn(assets,req.url.slice(1))&&req.url.startsWith("/")){send(200,"text/javascript",assets[req.url.slice(1)]);return;}
   if(req.url&&isDemoPath(req.url)){send(200,"text/html",renderDemoDashboard(req.url));return;}
   send(404,"text/plain","Página no disponible");
 });
 server.headersTimeout=3000;
 await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(port,"127.0.0.1",()=>{server.removeListener("error",reject);resolve();});});
 return server;
}
