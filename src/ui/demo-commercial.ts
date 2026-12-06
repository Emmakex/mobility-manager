// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Synthetic commercial projection only; no real contact data or CRM mutations.
import {listClients,listOpportunities,type ClientRecord,type OpportunityRecord} from "../crm/synthetic.ts";
export function summarizeDemoCommercial(clients:readonly ClientRecord[],opportunities:readonly OpportunityRecord[]){
 const clientById=new Map<string,ClientRecord>();
 for(const c of clients){
   if(clientById.has(c.id))throw new Error("duplicate client");
   clientById.set(c.id,c);
 }
 const seen=new Set<string>();
 const linked=opportunities.map(o=>{
   const client=clientById.get(o.clientId);
   if(seen.has(o.id)||!client||client.line!==o.line||!Number.isSafeInteger(o.expectedCents)||o.expectedCents<0)throw new Error("invalid opportunity link");
   seen.add(o.id);return {...o,clientName:client.name};
 });
 const open=linked.filter(o=>o.stage!=="Ganada");
 const total=(rows:readonly OpportunityRecord[])=>rows.reduce((sum,o)=>sum+o.expectedCents,0);
 return {source:"synthetic-fixtures" as const,clientCount:clients.length,
   qualifiedCount:clients.filter(c=>c.state==="Cualificado").length,
   openCount:open.length,openExpectedCents:total(open),
   wonCount:linked.length-open.length,
   lines:(["Transportes","Automoción"] as const).map(line=>({line,openCount:open.filter(o=>o.line===line).length,openExpectedCents:total(open.filter(o=>o.line===line))})),
   clients:clients.map(c=>({...c,opportunities:linked.filter(o=>o.clientId===c.id),
     openExpectedCents:total(open.filter(o=>o.clientId===c.id))})),
   opportunities:linked,actualResultsAvailable:false as const,executable:false as const};
}
export function demoCommercial(){
 const clients=listClients({offset:0,limit:50}),opportunities=listOpportunities({offset:0,limit:50});
 if(clients.nextOffset!==null||opportunities.nextOffset!==null)throw new Error("incomplete synthetic snapshot");
 return summarizeDemoCommercial(clients.rows,opportunities.rows);
}
