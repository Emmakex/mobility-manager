import assert from "node:assert/strict";
import {test} from "node:test";
import {GoogleSheetsReader} from "../src/crm/google-sheets.ts";
import {CrmReadError} from "../src/crm/reader.ts";
import {HEADERS,TAB_NAMES,DASHBOARD_LABELS} from "../src/crm/schema.ts";
import {privateSheetsReader} from "../src/crm/private-config.ts";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {InMemoryTransport} from "@modelcontextprotocol/sdk/inMemory.js";
import {createReaderServer} from "../src/mcp/server.ts";
const workbookId="synthetic_fixture_workbook_00000000";
const token="synthetic_token_not_a_credential";
type Options={duplicate?:boolean;overflow?:boolean;badHeader?:boolean;orphan?:boolean;formulaMissing?:boolean;badAmount?:boolean;denied?:boolean;badRange?:boolean;badLocale?:boolean;expanded?:boolean;missingId?:boolean;badEnum?:boolean;weighted?:boolean;singleCell?:boolean};
function mock(options:Options={}){
  const calls:URL[]=[];
  const fetcher:typeof fetch=async(input,init)=>{
    const u=new URL(String(input));calls.push(u);
    assert.equal(u.origin,"https://sheets.googleapis.com");assert.equal(init?.method,"GET");assert.equal(init?.redirect,"error");
    assert.equal(new Headers(init?.headers).get("authorization"),"Bearer "+token);
    if(options.denied)return new Response("private response must not leak",{status:403});
    if(!u.pathname.endsWith("/values:batchGet")){
      assert.equal(u.searchParams.get("fields"),"spreadsheetId,properties(locale,timeZone),sheets(properties(title,sheetType,gridProperties(rowCount,columnCount)))");
      return Response.json({spreadsheetId:workbookId,properties:{locale:options.badLocale?"en_US":"es_ES",timeZone:"Europe/Madrid"},sheets:TAB_NAMES.map(title=>({properties:{title,sheetType:"GRID",gridProperties:{rowCount:title==="Inicio"||title==="Rentabilidad"?50:options.expanded&&title==="Clientes"?1001:1000,columnCount:26}}}))});
    }
    const ranges=u.searchParams.getAll("ranges");
    return Response.json({spreadsheetId:workbookId,valueRanges:ranges.map((range,i)=>{
      const tab=range.split("!")[0].replace(/'/g,"");
      let values:(string|number|null)[][]=[];
      if(u.searchParams.get("valueRenderOption")==="FORMULA")values=[[options.formulaMissing?"":"=IF(A2=\"\",\"\",1)"]];
      else if(tab==="Dashboard")values=[["Indicador","Transportes","Automoción","Total"],...DASHBOARD_LABELS.map((l,i)=>[l,i===8?10000:i===2&&options.weighted?40.7385:0,i===8?null:0,i===8?10000:i===2&&options.weighted?40.7385:0])];
      else if(tab==="Inicio")values=[["REGLA OPERATIVA","CRM"]];
      else{
        values=[[...HEADERS[tab]]];
        if(tab==="Clientes"){values.push([options.missingId?"":"DEMO-1","Empresa de prueba","Empresa","Ambas","","","","Cualificado"]);if(options.duplicate)values.push([...values[1]]);if(options.overflow){while(values.length<301)values.push([]);values.push(["DEMO-2","Overflow"]);}if(options.badHeader)values[0][0]="Changed";}
        if(tab==="Oportunidades")values.push(["OP-1",options.orphan?"NOPE":"DEMO-1","Transportes","Servicio",options.badEnum?"Wrong":"Identificada",options.badAmount?"1.234,56":12.34]);
        if(tab==="Vehículos en venta")values.push(["STK-1","Furgoneta","","","","","","","","","",9500,"Disponible"]);
        if(tab==="Rentabilidad")for(const l of ["Transportes","Automoción","Común","TOTAL"])values.push([l,0,0,0,0,0]);
      }
      return {range:options.badRange&&i===0?"Other!A1:B1":options.singleCell?range.replace(/!([A-Z]+[0-9]+):\1$/,"!$1"):range,majorDimension:"ROWS",values};
    })});
  };
  return {reader:new GoogleSheetsReader({workbookId,token:async()=>token,fetcher}),calls};
}
const rejected=(options:Options,code:string)=>assert.rejects(()=>mock(options).reader.dashboard(),(e:unknown)=>e instanceof CrmReadError&&e.code===code&&!e.message.includes(token));
test("real reader contract with synthetic HTTP responses",async()=>{const {reader,calls}=mock();const d=await reader.dashboard();assert.equal(d.source,"google-sheets");assert.equal(d.inventoryCount,1);assert.equal(d.capacityPerTab,300);assert.equal(calls.length,3);assert.ok(calls[1].searchParams.getAll("ranges").length===25);assert.equal(calls[2].searchParams.get("valueRenderOption"),"FORMULA");});
test("shared clients match both lines, private fields omitted",async()=>{const r=await mock().reader.listClients({offset:0,limit:10},"Automoción");assert.equal(r.total,1);assert.deepEqual(Object.keys(r.rows[0]),["id","name","line","state"]);});
test("numeric cents and inventory projection",async()=>{const reader=mock().reader;assert.equal((await reader.listOpportunities({offset:0,limit:10})).rows[0].expectedCents,1234);assert.equal((await reader.listInventory({offset:0,limit:10})).rows[0].askingCents,950000);});
test("duplicate IDs fail closed",()=>rejected({duplicate:true},"DUPLICATE_ID"));
test("missing ID fails closed",()=>rejected({missingId:true},"MISSING_FIELD"));
test("capacity overflow fails closed",()=>rejected({overflow:true},"CAPACITY_REVIEW_REQUIRED"));
test("schema change fails closed",()=>rejected({badHeader:true},"SCHEMA_MISMATCH"));
test("orphan client reference fails closed",()=>rejected({orphan:true},"ORPHAN_REFERENCE"));
test("invalid enum fails closed",()=>rejected({badEnum:true},"INVALID_ENUM"));
test("localized strings cannot silently become amounts",()=>rejected({badAmount:true},"INVALID_AMOUNT"));
test("missing formula sentinel fails closed",()=>rejected({formulaMissing:true},"FORMULA_MISSING"));
test("provider denial is sanitized",()=>rejected({denied:true},"ACCESS_DENIED"));
test("mismatched range fails closed",()=>rejected({badRange:true},"RANGE_MISMATCH"));
test("unexpected locale fails closed",()=>rejected({badLocale:true},"SCHEMA_MISMATCH"));
test("expanded source grid requires review",()=>rejected({expanded:true},"CAPACITY_REVIEW_REQUIRED"));
test("private configuration must be explicit",()=>{assert.throws(()=>privateSheetsReader({}),CrmReadError);assert.throws(()=>new GoogleSheetsReader({workbookId:"../escape",token:async()=>token}),CrmReadError);});

test("weighted estimates round to nearest cent instead of rejecting fractional results",async()=>{
  const d=await mock({weighted:true}).reader.dashboard();
  const metrics=d.metrics;
  assert.equal(metrics[2].transport,4074);assert.equal(metrics[2].total,4074);
});
test("canonical single-cell formula ranges accepted",async()=>{
  assert.equal((await mock({singleCell:true}).reader.dashboard()).source,"google-sheets");
});
test("configured reader exposed via actual MCP protocol; errors remain redacted",async()=>{
  for(const options of [{},{denied:true}]){
    const server=createReaderServer(mock(options).reader),client=new Client({name:"reader-test",version:"0.1.0"});
    const [ct,st]=InMemoryTransport.createLinkedPair();
    try {
      await server.connect(st);await client.connect(ct);
      const r=await client.callTool({name:"crm_list_clients",arguments:{line:"Automoción",limit:1}});
      if("denied" in options){assert.equal(r.isError,true);assert.ok(JSON.stringify(r).includes("ACCESS_DENIED"));assert.ok(!JSON.stringify(r).includes("private response"));assert.ok(!JSON.stringify(r).includes(token));}
      else {assert.equal((r.structuredContent as Record<string,unknown>).source,"google-sheets");assert.equal((r.structuredContent as Record<string,unknown>).total,1);}
    }finally{await client.close();await server.close();}
  }
});

test("provider bad request reports only fixed operation and status",async()=>{
 const reader=new GoogleSheetsReader({workbookId,token:async()=>token,fetcher:async()=>new Response("secret raw response "+token,{status:400})});
 await assert.rejects(()=>reader.dashboard(),(e:unknown)=>e instanceof CrmReadError&&e.code==="INVALID_PROVIDER_REQUEST"&&e.diagnostic?.operation==="metadata"&&e.diagnostic.httpStatus===400&&!JSON.stringify(e).includes(token));
});
test("provider network error is allowlisted and redacted",async()=>{
 const reader=new GoogleSheetsReader({workbookId,token:async()=>token,fetcher:async()=>{throw new TypeError("secret URL "+token,{cause:{code:"ENOTFOUND"}});}});
 await assert.rejects(()=>reader.dashboard(),(e:unknown)=>e instanceof CrmReadError&&e.code==="PROVIDER_UNAVAILABLE"&&e.diagnostic?.networkCode==="ENOTFOUND"&&!JSON.stringify(e).includes(token));
});
test("invalid JSON does not expose provider body",async()=>{
 const reader=new GoogleSheetsReader({workbookId,token:async()=>token,fetcher:async()=>new Response("invalid "+token)});
 await assert.rejects(()=>reader.dashboard(),(e:unknown)=>e instanceof CrmReadError&&e.code==="INVALID_RESPONSE"&&e.diagnostic?.operation==="metadata"&&!JSON.stringify(e).includes(token));
});
