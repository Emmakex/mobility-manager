// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Initial connection acceptance only. Never loads the CRM adapter.
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {z} from "zod";
import {STATUS_TOOL,READ_SCOPE} from "../auth/mcp-resource.ts";
export function createStatusServer(readDashboard?:()=>Promise<Record<string,unknown>>){
  const server=new McpServer({name:"kairoseth-mobility-connection",version:"0.1.0"});
  server.registerTool(STATUS_TOOL,{
    description:readDashboard?"Check the authenticated Mobility Manager dashboard connection. Writes disabled.":"Check the authenticated Mobility Manager connection. No CRM data or write capability.",
    inputSchema:z.object({}).strict(),annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
    _meta:{securitySchemes:[{type:"oauth2",scopes:[READ_SCOPE]}]}
  },()=>{
    const result={service:"kairoseth-mobility-manager",mode:readDashboard?"dashboard-read":"connection-check",crmEnabled:!!readDashboard,writesEnabled:false};
    return {content:[{type:"text" as const,text:JSON.stringify(result)}],structuredContent:result};
  });
  if(readDashboard)server.registerTool("mobility_get_dashboard",{description:"Read aggregate financial and operational indicators from the private CRM workbook. No individual records or writes.",inputSchema:z.object({}).strict(),annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},_meta:{securitySchemes:[{type:"oauth2",scopes:[READ_SCOPE]}]}},async()=>{
    try{const value=await readDashboard();return {content:[{type:"text" as const,text:JSON.stringify(value)}],structuredContent:value};}
    catch{return {isError:true,content:[{type:"text" as const,text:"CRM_DASHBOARD_UNAVAILABLE"}]};}
  });
  return server;
}
