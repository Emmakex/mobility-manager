// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import {test} from "node:test";
import assert from "node:assert/strict";
import {HEADERS,MAX_GRID_ROWS,RECORD_CAPACITY} from "../src/crm/schema.ts";
import {GoogleSheetsReader} from "../src/crm/google-sheets.ts";
import {clientGridReadUrl,validateClientGrid} from "../src/crm/client-grid-validation.ts";
const ID="synthetic-workbook",AT="2026-12-09T12:00:00.000Z";
type Cell=Record<string,unknown>;
const value=(s:string):Cell=>({userEnteredValue:{stringValue:s},effectiveValue:{stringValue:s}});
const validation=(values:string[]):Cell=>({dataValidation:{condition:{type:"ONE_OF_LIST",values:values.map(userEnteredValue=>({userEnteredValue}))},strict:true}});
function fixture(){
 const rowData=Array.from({length:RECORD_CAPACITY+1},(_,i)=>({values:i===0?HEADERS.Clientes.map(value):Array.from({length:11},(_,j):Cell=>{
  if(j===2)return validation(["Empresa","Autónomo","Particular"]);
  if(j===3)return validation(["Transportes","Automoción","Ambas"]);
  if(j===7)return validation(["Identificado","Cualificado","Activo","Inactivo"]);
  return {};
 })}));
 return {spreadsheetId:ID,properties:{locale:"es_ES",timeZone:"Europe/Madrid"},sheets:[{properties:{title:"Clientes",sheetType:"GRID",gridProperties:{rowCount:MAX_GRID_ROWS,columnCount:26}},data:[{startRow:0,startColumn:0,rowData}]}]};
}
const rows=(x:ReturnType<typeof fixture>)=>x.sheets[0].data[0].rowData;
test("fixed read-only grid URL includes exact range and field mask",()=>{
 const u=clientGridReadUrl(ID);
 assert.equal(u.origin,"https://sheets.googleapis.com");
 assert.equal(u.pathname,"/v4/spreadsheets/"+ID);
 assert.equal(u.searchParams.get("ranges"),"'Clientes'!A1:K1000");
 assert.equal(u.searchParams.get("includeGridData"),"true");
 const mask=u.searchParams.get("fields")??"";
 assert.equal(mask,[
  "spreadsheetId",
  "properties(locale,timeZone)",
  "sheets(properties(title,sheetType,gridProperties(rowCount,columnCount)),",
 ].slice(0,2).join(",")+",sheets("+
  "properties(title,sheetType,gridProperties(rowCount,columnCount)),"+
  "data(startRow,startColumn,rowData(values(userEnteredValue,effectiveValue,"+
  "dataValidation(condition(type,values(userEnteredValue)),strict)"+"))))");
 let depth=0;
 for(const ch of mask){if(ch==="(")depth++;if(ch===")")depth--;assert.ok(depth>=0);}
 assert.equal(depth,0);
 assert.throws(()=>clientGridReadUrl("../other"),/CLIENT_WORKBOOK_ID/);
});
test("valid grid preserves literal record and pads omitted trailing blank rows",()=>{
 const x=fixture(),r=rows(x)[1].values;
 r[0]=value("CLI-001");r[1]=value("Synthetic client");
 r[3]={...r[3],...value("Transportes")};r[7]={...r[7],...value("Identificado")};
 const grid=validateClientGrid(x,ID,AT);
 assert.equal(grid.rows.length,MAX_GRID_ROWS);
 assert.equal(grid.rows[1][1],"Synthetic client");
 assert.deepEqual(grid.rows[999],Array(11).fill(null));
});
test("rejects foreign identity, schema, truncated eligible rows and altered rules",()=>{
 const x=fixture();assert.throws(()=>validateClientGrid(x,"other",AT),/CLIENT_WORKBOOK_MISMATCH/);
 const y=fixture();y.sheets[0].properties.gridProperties.columnCount=12;
 assert.throws(()=>validateClientGrid(y,ID,AT),/CLIENT_GRID_RESPONSE/);
 const t=fixture();rows(t).pop();
 assert.throws(()=>validateClientGrid(t,ID,AT),/CLIENT_GRID_RESPONSE/);
 const z=fixture();rows(z)[300].values[3]=validation(["Transportes"]);
 assert.throws(()=>validateClientGrid(z,ID,AT),/CLIENT_GRID_VALIDATION/);
 const b=fixture();rows(b)[200].values[1]=validation(["name"]);
 assert.throws(()=>validateClientGrid(b,ID,AT),/CLIENT_GRID_VALIDATION/);
});
test("rejects formulas, error values and inconsistent effective values",()=>{
 const x=fixture();rows(x)[1].values[0]={userEnteredValue:{formulaValue:"=1"},effectiveValue:{numberValue:1}};
 assert.throws(()=>validateClientGrid(x,ID,AT),/CLIENT_GRID_RESPONSE/);
 const y=fixture();rows(y)[1].values[0]={userEnteredValue:{stringValue:"x"},effectiveValue:{errorValue:{type:"REF"}}};
 assert.throws(()=>validateClientGrid(y,ID,AT),/CLIENT_GRID_RESPONSE/);
 const z=fixture();rows(z)[1].values[0]={userEnteredValue:{stringValue:"x"},effectiveValue:{stringValue:"y"}};
 assert.throws(()=>validateClientGrid(z,ID,AT),/CLIENT_GRID_EFFECTIVE_MISMATCH/);
});
test("rejects unexpected nonempty cells beyond writable record capacity",()=>{
 const x=fixture();rows(x).push({values:[value("unexpected")]});
 assert.throws(()=>validateClientGrid(x,ID,AT),/CLIENT_GRID_CAPACITY/);
});

test("internal grid reader uses one authenticated bounded GET with no fallback",async()=>{
 const id="synthetic-workbook-identifier";
 const x=fixture();x.spreadsheetId=id;
 let calls=0;
 const reader=new GoogleSheetsReader({workbookId:id,token:async()=>"synthetic-read-only-token",fetcher:async(input,init)=>{
  calls++;
  assert.equal(String(input),clientGridReadUrl(id).href);
  assert.equal(init?.method,"GET");
  assert.equal(init?.redirect,"error");
  assert.equal(new Headers(init?.headers).get("authorization"),"Bearer synthetic-read-only-token");
  return new Response(JSON.stringify(x));
 }});
 assert.equal((await reader.validatedClientGrid()).rows.length,MAX_GRID_ROWS);
 assert.equal(calls,1);
});
test("internal grid reader redacts schema failure and does not retry",async()=>{
 let calls=0;
 const reader=new GoogleSheetsReader({workbookId:"synthetic-workbook-identifier",token:async()=>"synthetic-read-only-token",fetcher:async()=>{
  calls++;return new Response(JSON.stringify({private:"do not print"}));
 }});
 await assert.rejects(reader.validatedClientGrid(),(e:unknown)=>e instanceof Error&&"code" in e&&e.code==="CLIENT_GRID_VALIDATION_FAILED");
 assert.equal(calls,1);
});
