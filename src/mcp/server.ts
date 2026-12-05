import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type {CrmReader} from "../crm/reader.ts";
import {CrmReadError} from "../crm/reader.ts";
import { dashboard, listClients, listOpportunities, listInventory } from "../crm/synthetic.ts";
import { transportMargin, transportQuote, evaluatePurchase, MAX_CENTS, MAX_METRES, MAX_MINUTES } from "../domain/finance.ts";

const cents = z.number().int().min(0).max(MAX_CENTS);
const pagination = {offset:z.number().int().min(0).max(10_000).default(0),limit:z.number().int().min(1).max(50).default(20)};
const line = z.enum(["Transportes","Automoción"]);
const flags = {readOnlyHint:true, destructiveHint:false, idempotentHint:true, openWorldHint:false};
function result(value: Record<string,unknown>) {
  return {content:[{type:"text" as const,text:JSON.stringify(value)}],structuredContent:value};
}
function estimate(fn: () => Record<string,unknown>) {
  try { return result(fn()); }
  catch (e) {
    if (!(e instanceof RangeError)) throw e;
    return {isError:true,content:[{type:"text" as const,text:"Invalid calculation inputs"}]};
  }
}
async function read(fn:()=>Promise<Record<string,unknown>>|Record<string,unknown>){
  try {return result(await fn());} catch(e){return {isError:true,content:[{type:"text" as const,text:e instanceof CrmReadError?e.code:"CRM_READ_FAILED"}]};}
}
// Local stdio only; no public authentication gateway.
export function createSyntheticServer(){return createReaderServer({dashboard,listClients,listOpportunities,listInventory});}
export function createReaderServer(reader:CrmReader) {
  const server = new McpServer({name:"kairoseth-mobility-manager-lab",version:"0.1.0"});
  server.registerTool("mobility_get_dashboard",{description:"CRM dashboard with explicit source; synthetic or configured private workbook.",inputSchema:z.object({}).strict(),annotations:flags},()=>read(()=>reader.dashboard()));
  server.registerTool("crm_list_clients",{description:"List client records, bounded pagination; no contact data.",inputSchema:z.object({...pagination,line:line.optional()}).strict(),annotations:flags},a=>read(()=>reader.listClients(a,a.line)));
  server.registerTool("crm_list_opportunities",{description:"List opportunities, bounded pagination.",inputSchema:z.object({...pagination,line:line.optional()}).strict(),annotations:flags},a=>read(()=>reader.listOpportunities(a,a.line)));
  server.registerTool("vehicle_list_inventory",{description:"List inventory, bounded pagination; explicit data source.",inputSchema:z.object({...pagination,kind:z.enum(["Furgoneta","Turismo"]).optional()}).strict(),annotations:flags},a=>read(()=>reader.listInventory(a,a.kind)));
  server.registerTool("transport_calculate_margin",{description:"Direct margin estimate. EUR cents net of VAT, total metres including return, duration minutes; margin ratios in basis points.",inputSchema:z.object({revenueCents:cents,fuelCents:cents,tollParkingCents:cents,otherDirectCents:cents,totalMetres:z.number().int().min(0).max(MAX_METRES),durationMinutes:z.number().int().min(0).max(MAX_MINUTES)}).strict(),annotations:flags},a=>estimate(()=>transportMargin(a)));
  server.registerTool("transport_calculate_quote",{description:"Calculate suggested net-of-VAT quote from costs and target margin in basis points; not an offer.",inputSchema:z.object({directCostCents:cents,allocatedOverheadCents:cents,targetMarginBps:z.number().int().min(0).max(9000)}).strict(),annotations:flags},a=>estimate(()=>transportQuote(a)));
  server.registerTool("vehicle_evaluate_purchase",{description:"Estimate vehicle purchase economics in EUR cents net of VAT; no purchase or commitment.",inputSchema:z.object({purchaseCents:cents,reconditioningCents:cents,paperworkCents:cents,advertisingCents:cents,warrantyReserveCents:cents,otherCents:cents,expectedSaleCents:cents}).strict(),annotations:flags},a=>estimate(()=>evaluatePurchase(a)));
  return server;
}
