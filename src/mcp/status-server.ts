// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Initial connection acceptance only. Never loads the CRM adapter.
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {z} from "zod";
import {STATUS_TOOL,READ_SCOPE} from "../auth/mcp-resource.ts";
export function createStatusServer(readDashboard?:()=>Promise<Record<string,unknown>>){
  const server=new McpServer({name:"kairoseth-mobility-connection",version:"0.1.0"});
  registerStatus(server,readDashboard?"dashboard-read":"connection-check");
}
