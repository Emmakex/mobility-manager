import test from "node:test";
import assert from "node:assert/strict";
import {demoCommercial,summarizeDemoCommercial} from "../src/ui/demo-commercial.ts";
import {listClients,listOpportunities} from "../src/crm/synthetic.ts";
import {renderDemoDashboard} from "../src/ui/demo-dashboard.ts";
test("commercial projection agrees with existing synthetic CRM counts and pipeline",()=>{
 const d=demoCommercial();assert.equal(d.clientCount,2);assert.equal(d.qualifiedCount,1);
 assert.equal(d.openCount,2);assert.equal(d.openExpectedCents,925000);assert.equal(d.actualResultsAvailable,false);assert.equal(d.executable,false);
});
test("links opportunity to client and preserves line separation",()=>{
 const d=demoCommercial();assert.equal(d.lines[0]!.openExpectedCents,25000);assert.equal(d.lines[1]!.openExpectedCents,900000);
 assert.equal(d.clients[0]!.opportunities[0]!.clientName,d.clients[0]!.name);
});
test("rejects orphan and mismatched links and duplicate records",()=>{
 const c=listClients({offset:0,limit:50}).rows,o=listOpportunities({offset:0,limit:50}).rows;
 assert.throws(()=>summarizeDemoCommercial([],o));
 assert.throws(()=>summarizeDemoCommercial([...c,c[0]!],o));
 assert.throws(()=>summarizeDemoCommercial(c,[...o,o[0]!]));
 assert.throws(()=>summarizeDemoCommercial(c,[{...o[0]!,line:"Automoción"}]));
});
test("won values are not counted as open and empty snapshot is explicit",()=>{
 const c=listClients({offset:0,limit:50}).rows,o=listOpportunities({offset:0,limit:50}).rows;
 const d=summarizeDemoCommercial(c,[{...o[0]!,stage:"Ganada"}]);
 assert.equal(d.openExpectedCents,0);assert.equal(d.wonCount,1);
 assert.equal(summarizeDemoCommercial([],[]).clientCount,0);
});
test("commercial views link stable record anchors without scripts or write controls",()=>{
 const c=renderDemoDashboard("/clientes","public-demo"),o=renderDemoDashboard("/oportunidades","public-demo");
 assert.match(c,/<details id="DEMO-CLI-001">/);assert.match(c,/href="\/oportunidades#DEMO-OPP-001"/);
 assert.match(o,/id="DEMO-OPP-001"/);assert.match(o,/href="\/clientes#DEMO-CLI-001"/);
 for(const html of [c,o]){assert.match(html,/Datos sintéticos/);assert.doesNotMatch(html,/<script|<form|<button/);}
});
