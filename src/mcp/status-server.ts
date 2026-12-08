// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {z} from "zod";
import {STATUS_TOOL,READ_SCOPE} from "../auth/mcp-resource.ts";
const flags={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};
const meta={securitySchemes:[{type:"oauth2",scopes:[READ_SCOPE]}]};
export function registerStatus(server:McpServer,mode:"connection-check"|"dashboard-read"|"records-read"){
  server.registerTool(STATUS_TOOL,{
    description:mode==="connection-check"?"Check the authenticated Mobility Manager connection. No CRM data or write capability.":"Check the authenticated Mobility Manager CRM connection. Writes disabled.",
    inputSchema:z.object({}).strict(),annotations:flags,_meta:meta
  },()=>{
    const result={service:"kairoseth-mobility-manager",mode,crmEnabled:mode!=="connection-check",writesEnabled:false};
    return {content:[{type:"text" as const,text:JSON.stringify(result)}],structuredContent:result};
  });
}
export function createStatusServer(readDashboard?:()=>Promise<Record<string,unknown>>){
  const server=new McpServer({name:"kairoseth-mobility-connection",version:"0.1.0"});
  registerStatus(server,readDashboard?"dashboard-read":"connection-check");
  if(readDashboard)server.registerTool("mobility_get_dashboard",{description:"Read aggregate financial and operational indicators from the private CRM workbook. No individual records or writes.",inputSchema:z.object({}).strict(),annotations:flags,_meta:meta},async()=>{
    try{const value=await readDashboard();return {content:[{type:"text" as const,text:JSON.stringify(value)}],structuredContent:value};}
    catch{return {isError:true,content:[{type:"text" as const,text:"CRM_DASHBOARD_UNAVAILABLE"}]};}
  });
  return server;
}
