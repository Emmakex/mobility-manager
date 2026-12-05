import assert from "node:assert/strict";
import {test} from "node:test";
import {dashboard,listClients,listOpportunities,listInventory} from "../src/crm/synthetic.ts";
test("synthetic labels and line filter",()=>{const r=listClients({offset:0,limit:10},"Transportes");assert.equal(r.source,"synthetic-fixtures");assert.equal(r.total,1);assert.equal(r.rows[0].id,"DEMO-CLI-001");});
test("bounded pages and next offset",()=>{assert.equal(listClients({offset:0,limit:1}).nextOffset,1);assert.equal(listClients({offset:1,limit:1}).nextOffset,null);assert.deepEqual(listClients({offset:99,limit:1}).rows,[]);assert.throws(()=>listClients({offset:0,limit:51}),RangeError);});
test("returned rows do not alter fixtures",()=>{const r=listClients({offset:0,limit:1});r.rows[0].name="changed";assert.notEqual(listClients({offset:0,limit:1}).rows[0].name,"changed");});
test("opportunity and stock filtering",()=>{assert.equal(listOpportunities({offset:0,limit:20},"Automoción").total,1);assert.equal(listInventory({offset:0,limit:20},"Furgoneta").total,1);});
test("dashboard is explicitly synthetic",()=>{const d=dashboard();assert.equal(d.actualResultsAvailable,false);assert.equal(d.lines.length,2);assert.equal(d.inventoryCount,2);});
