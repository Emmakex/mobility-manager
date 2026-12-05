// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Initial connection acceptance only. Never loads the CRM adapter.
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {z} from "zod";
import {STATUS_TOOL,READ_SCOPE} from "../auth/mcp-resource.ts";
export function createStatusServer(){
  const server=new McpServer({name:"kairoseth-mobility-connection",version:"0.1.0"});
  server.registerTool(STATUS_TOOL,{
    description:"Check the authenticated Mobility Manager connection. No CRM data or write capability.",
    inputSchema:z.object({}).strict(),annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
    _meta:{securitySchemes:[{type:"oauth2",scopes:[READ_SCOPE]}]}
  },()=>{
    const result={service:"kairoseth-mobility-manager",mode:"connection-check",crmEnabled:false,writesEnabled:false};
    return {content:[{type:"text" as const,text:JSON.stringify(result)}],structuredContent:result};
  });
  return server;
}
