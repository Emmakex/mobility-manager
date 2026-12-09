// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Scoped network adapter candidate; never instantiate with the read-only workload.
// A trusted executor must obtain exclusive-writer custody and reserve a durable intent.
import {z} from "zod";
import type {prepareClientCellWrite} from "./client-cell-write.ts";
type Body=ReturnType<typeof prepareClientCellWrite>["body"];
const entry=z.object({range:z.string().regex(/^'Clientes'![ABDH](?:[2-9]|[1-9][0-9]|[12][0-9]{2}|30[01])$/),majorDimension:z.literal("ROWS"),values:z.tuple([z.tuple([z.string().min(1).max(160)])])}).strict();
const bodySchema=z.object({valueInputOption:z.literal("RAW"),data:z.array(entry).min(1).max(4)}).strict();
const literal=(v:string)=>v.trim()===v&&!/[\u0000-\u001f\u007f-\u009f]/.test(v)&&!/^[\s\uFEFF]*[=+\-@]/.test(v);
function validate(raw:Body){
 const p=bodySchema.parse(raw),cols=p.data.map(v=>v.range.match(/!([A-Z])([0-9]+)$/)!);
 const values=p.data.map(v=>v.values[0][0]);
 if(!cols.every(c=>c[2]===cols[0][2])||values.some(v=>!literal(v)))throw Error("WRITE_BODY_INVALID");
 if(cols.length===1&&cols[0][1]==="B")return p;
 if(cols.map(c=>c[1]).join("")!=="ABDH"||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(values[0])||!["Transportes","Automoción","Ambas"].includes(values[2])||values[3]!=="Identificado")throw Error("WRITE_BODY_INVALID");
 return p;
}
export function clientWriteTransport(config:{workbookId:string;token:()=>Promise<string>;fetcher?:typeof fetch}){
 if(!/^[A-Za-z0-9_-]{20,150}$/.test(config.workbookId))throw Error("WRITE_WORKBOOK_INVALID");
 const url="https://sheets.googleapis.com/v4/spreadsheets/"+config.workbookId+"/values:batchUpdate";
 const token=config.token,send=config.fetcher??fetch;
 return async(raw:Body):Promise<void>=>{
   const body=validate(raw);
   const access=await token();
   if(!/^[A-Za-z0-9._~+\/-]{20,8192}={0,2}$/.test(access))throw Error("WRITE_TOKEN_INVALID");
   const response=await send(url,{method:"POST",headers:{Authorization:"Bearer "+access,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
   // HTTP acknowledgement is deliberately not treated as proof of the exact result.
   // Do not retain response data or provider error messages. Executor re-reads the grid.
   await response.body?.cancel().catch(()=>{});
   if(!response.ok)throw Error("WRITE_PROVIDER_UNCERTAIN");
 };
}
