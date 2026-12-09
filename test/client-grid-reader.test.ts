import test from "node:test";
import assert from "node:assert/strict";
import {HEADERS} from "../src/crm/schema.ts";
import {projectValidatedClientGrid,validatedClientGridReader} from "../src/crm/client-grid-reader.ts";
import {previewClientOperation} from "../src/crm/client-operation-plan.ts";
import {clientGridSnapshot,prepareClientCellWrite} from "../src/crm/client-cell-write.ts";
const id="fixture_workbook_123456789",sheetId=2,at="2026-01-01T10:00:00.000Z";
const value=(s:string)=>({userEnteredValue:{stringValue:s},effectiveValue:{stringValue:s}});
const validation=(values:string[])=>({dataValidation:{condition:{type:"ONE_OF_LIST",values:values.map(userEnteredValue=>({userEnteredValue}))},strict:true,showCustomUi:true}});
function fixture(){
 const rows=[{values:HEADERS.Clientes.map(value)}];
 for(let i=1;i<=300;i++){
 const values:unknown[]=Array.from({length:11},()=>({}));
 values[2]=validation(["Empresa","Autónomo","Particular"]);
 values[3]=validation(["Transportes","Automoción","Ambas"]);
 values[7]=validation(["Identificado","Cualificado","Activo","Inactivo"]);
 values[9]={userEnteredFormat:{numberFormat:{type:"DATE",pattern:"dd/mm/yyyy"}}};
 rows.push({values:values as ReturnType<typeof value>[]});
 }
 return {spreadsheetId:id,properties:{locale:"es_ES",timeZone:"Europe/Madrid"},sheets:[{properties:{sheetId,title:"Clientes",sheetType:"GRID",gridProperties:{rowCount:1000,columnCount:26}},data:[{rowData:rows}]}]};
}
test("validated grid reads the complete row range, strict rules and empty eligible cells",()=>{
 const g=projectValidatedClientGrid(fixture(),id,sheetId,at);
 assert.equal(g.rows.length,1000);assert.equal(g.rows[1][0],null);
 const plan=previewClientOperation({workspaceId:"mobility-owner",actorId:"fixture-owner",requestId:"11111111-1111-4111-8111-111111111111",createdAt:at,expiresAt:"2026-01-01T10:05:00.000Z"},clientGridSnapshot(g),{operation:"create",clientId:"CLI-1",name:"Cliente fixture",line:"Ambas"});
 assert.equal(prepareClientCellWrite(plan,g,at).row,2);
});
test("validated grid fails closed on identity, validation, formulas, extra cells and effective mismatch",()=>{
 assert.throws(()=>projectValidatedClientGrid(fixture(),id,3,at));
 for(const mutate of [
 (r:ReturnType<typeof fixture>)=>{r.sheets[0].data[0].rowData[1].values[3]={} as ReturnType<typeof value>;},
 (r:ReturnType<typeof fixture>)=>{r.sheets[0].data[0].rowData[1].values[0]={userEnteredValue:{formulaValue:"=1"},effectiveValue:{numberValue:1}} as unknown as ReturnType<typeof value>;},
 (r:ReturnType<typeof fixture>)=>{r.sheets[0].data[0].rowData[1].values.push(value("Extra"));},
 (r:ReturnType<typeof fixture>)=>{r.sheets[0].data[0].rowData[1].values[1]={...value("Name"),effectiveValue:{stringValue:"Other"}};},
 (r:ReturnType<typeof fixture>)=>{r.sheets[0].data[0].rowData[300].values[9]={} as ReturnType<typeof value>;}
 ]){const r=fixture();mutate(r);assert.throws(()=>projectValidatedClientGrid(r,id,sheetId,at));}
});
test("provider reader requests only the designated sheet with bounded projection",async()=>{
 let calls=0;
 const read=validatedClientGridReader({workbookId:id,sheetId,token:async()=>"fixture-token-value-123456",now:()=>Date.parse(at),fetcher:async(input,init)=>{
 calls++;const u=new URL(String(input));assert.equal(u.origin,"https://sheets.googleapis.com");assert.equal(u.pathname,"/v4/spreadsheets/"+id);assert.equal(u.searchParams.get("ranges"),"'Clientes'!A:Z");assert.equal(init?.method,"GET");assert.equal(init?.redirect,"error");
 return new Response(JSON.stringify(fixture()),{status:200});
 }});
 assert.equal((await read()).rows.length,1000);assert.equal(calls,1);
});
