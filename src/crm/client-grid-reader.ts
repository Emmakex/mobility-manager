// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Read-only provider adapter for the reviewed client writer; no production wiring.
import {z} from "zod";
import {HEADERS,MAX_GRID_ROWS,RECORD_CAPACITY} from "./schema.ts";
import {clientGridSnapshot} from "./client-cell-write.ts";
const extended=z.union([z.object({stringValue:z.string().min(1).max(50000)}).strict(),z.object({numberValue:z.number().finite()}).strict(),z.object({boolValue:z.boolean()}).strict()]);
const rule=z.object({condition:z.object({type:z.literal("ONE_OF_LIST"),values:z.array(z.object({userEnteredValue:z.string()}).strict())}).strict(),strict:z.literal(true),showCustomUi:z.boolean().optional(),inputMessage:z.string().optional()}).strict();
const cell=z.object({userEnteredValue:extended.optional(),effectiveValue:extended.optional(),dataValidation:rule.optional(),userEnteredFormat:z.object({numberFormat:z.object({type:z.string(),pattern:z.string().optional()}).strict().optional()}).strict().optional()}).strict();
const metadata=z.object({spreadsheetId:z.string(),properties:z.object({locale:z.literal("es_ES"),timeZone:z.literal("Europe/Madrid")}).strict(),sheets:z.tuple([z.object({properties:z.object({sheetId:z.number().int().nonnegative(),title:z.literal("Clientes"),sheetType:z.literal("GRID"),gridProperties:z.object({rowCount:z.number().int().min(RECORD_CAPACITY+1).max(MAX_GRID_ROWS),columnCount:z.number().int().min(11).max(26)}).strict()}).strict(),merges:z.array(z.unknown()).max(0).optional(),protectedRanges:z.array(z.unknown()).max(0).optional(),data:z.tuple([z.object({startRow:z.literal(0).optional(),startColumn:z.literal(0).optional(),rowData:z.array(z.object({values:z.array(cell).max(26).optional()}).strict()).max(MAX_GRID_ROWS)}).strict()])}).strict()])}).strict();
const expected:Readonly<Record<number,readonly string[]>>={2:["Empresa","Autónomo","Particular"],3:["Transportes","Automoción","Ambas"],7:["Identificado","Cualificado","Activo","Inactivo"]};
function primitive(v:z.infer<typeof extended>|undefined){
 if(!v)return null;
 return "stringValue" in v?v.stringValue:"numberValue" in v?v.numberValue:v.boolValue;
}
export function projectValidatedClientGrid(raw:unknown,workbookId:string,sheetId:number,asOf:string){
 const m=metadata.parse(raw),s=m.sheets[0],g=s.properties.gridProperties,d=s.data[0].rowData;
 if(m.spreadsheetId!==workbookId||s.properties.sheetId!==sheetId||d.length>g.rowCount)throw Error("CLIENT_GRID_IDENTITY");
 const rows=Array.from({length:g.rowCount},(_,i)=>{
   const cells=d[i]?.values??[];
   if(cells.length>g.columnCount)throw Error("CLIENT_GRID_WIDTH");
   const row=Array.from({length:11},(_,j)=>{
     const v=cells[j],entered=primitive(v?.userEnteredValue),effective=primitive(v?.effectiveValue);
     if(entered!==effective)throw Error("CLIENT_GRID_EFFECTIVE_MISMATCH");
     const wanted=i>=1&&i<=RECORD_CAPACITY?expected[j]:undefined;
     const actual=v?.dataValidation;
     if(wanted){
       if(!actual||JSON.stringify(actual.condition.values.map(x=>x.userEnteredValue))!==JSON.stringify(wanted))throw Error("CLIENT_GRID_VALIDATION");
       if(entered!==null&&(typeof entered!=="string"||!wanted.includes(entered)))throw Error("CLIENT_GRID_INVALID_OPTION");
     }else if(actual)throw Error("CLIENT_GRID_UNEXPECTED_VALIDATION");
     if(i>=1&&i<=RECORD_CAPACITY&&j===9&&(v?.userEnteredFormat?.numberFormat?.type!=="DATE"||v.userEnteredFormat.numberFormat.pattern!=="dd/mm/yyyy"))throw Error("CLIENT_GRID_DATE_FORMAT");
     return entered;
   });
   // The CRM schema ends at K. Never create a client on a row with other entered values.
   if(cells.slice(11).some(v=>v.userEnteredValue!==undefined||v.effectiveValue!==undefined||v.dataValidation!==undefined))throw Error("CLIENT_GRID_EXTRA_CONTENT");
   return row;
 });
 if(JSON.stringify(rows[0])!==JSON.stringify(HEADERS.Clientes))throw Error("CLIENT_GRID_HEADER");
 const result={source:"google-sheets" as const,asOf,rowCount:g.rowCount,rows};
 clientGridSnapshot(result);
 return result;
}
// Fixed bounded range, selected fields only. Configured identity comes from a trusted runtime.
export function validatedClientGridReader(o:{workbookId:string;sheetId:number;token:()=>Promise<string>;fetcher?:typeof fetch;now?:()=>number}){
 if(!/^[A-Za-z0-9_-]{20,150}$/.test(o.workbookId)||!Number.isSafeInteger(o.sheetId)||o.sheetId<0)throw Error("CLIENT_GRID_CONFIG");
 const id=o.workbookId,sheetId=o.sheetId,token=o.token,send=o.fetcher??fetch,now=o.now??Date.now;
 const url=new URL("https://sheets.googleapis.com/v4/spreadsheets/"+id);
 url.searchParams.set("ranges","'Clientes'!A:Z");
 url.searchParams.set("fields","spreadsheetId,properties(locale,timeZone),sheets(properties(sheetId,title,sheetType,gridProperties(rowCount,columnCount)),merges,protectedRanges,data(startRow,startColumn,rowData(values(userEnteredValue,effectiveValue,dataValidation,userEnteredFormat(numberFormat)))))");
 return async()=>{
   const started=now(),access=await token();
   if(!/^[A-Za-z0-9._~+\/-]{20,8192}={0,2}$/.test(access))throw Error("CLIENT_GRID_CREDENTIAL");
   const res=await send(url,{method:"GET",headers:{Authorization:"Bearer "+access,Accept:"application/json"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
   if(!res.ok||!res.body){await res.body?.cancel().catch(()=>{});throw Error("CLIENT_GRID_PROVIDER");}
   const reader=res.body.getReader(),chunks:Buffer[]=[];let total=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>4_000_000){await reader.cancel();throw Error("CLIENT_GRID_LIMIT");}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}
   const finished=now();if(finished<started||finished-started>30000)throw Error("CLIENT_GRID_STALE");
   return projectValidatedClientGrid(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks))),id,sheetId,new Date(started).toISOString());
 };
}
