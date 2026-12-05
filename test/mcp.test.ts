import assert from "node:assert/strict";
import {test} from "node:test";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {InMemoryTransport} from "@modelcontextprotocol/sdk/inMemory.js";
import {createSyntheticServer} from "../src/mcp/server.ts";
test("actual SDK handshake, discovery, calls and rejection",async()=>{
  const server=createSyntheticServer();
  const client=new Client({name:"mobility-test",version:"0.1.0"});
  const [ct,st]=InMemoryTransport.createLinkedPair();
  try {
    await server.connect(st);
    await client.connect(ct);
    const tools=(await client.listTools()).tools;
    assert.deepEqual(tools.map(t=>t.name).sort(),[
      "crm_list_clients","crm_list_opportunities","mobility_get_dashboard",
      "transport_calculate_margin","transport_calculate_quote","vehicle_evaluate_purchase","vehicle_list_inventory"
    ]);
    assert.ok(tools.every(t=>t.annotations?.readOnlyHint===true));
    const dashboard=await client.callTool({name:"mobility_get_dashboard",arguments:{}});
    assert.equal(dashboard.isError,undefined);
    assert.equal((dashboard.structuredContent as Record<string,unknown>).source,"synthetic-fixtures");
    const quote=await client.callTool({name:"transport_calculate_quote",arguments:{directCostCents:8000,allocatedOverheadCents:2000,targetMarginBps:2000}});
    assert.equal((quote.structuredContent as Record<string,unknown>).suggestedPriceCents,12500);
    const page=await client.callTool({name:"crm_list_clients",arguments:{line:"Transportes",limit:1}});
    assert.equal((page.structuredContent as Record<string,unknown>).total,1);
    const bad=await client.callTool({name:"crm_list_clients",arguments:{limit:51}});
    assert.equal(bad.isError,true);
    const injected=await client.callTool({name:"crm_list_clients",arguments:{workspaceId:"other"}});
    assert.equal(injected.isError,true);
    const invalid=await client.callTool({name:"transport_calculate_quote",arguments:{directCostCents:0,allocatedOverheadCents:0,targetMarginBps:2000}});
    assert.equal(invalid.isError,true);
  } finally {await client.close();await server.close();}
});
