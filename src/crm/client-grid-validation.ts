// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Read-only candidate. No credential acquisition, network calls or mutation.
import {z} from "zod";
import {HEADERS,RECORD_CAPACITY,MAX_GRID_ROWS,a1} from "./schema.ts";
import {clientGridSnapshot} from "./client-cell-write.ts";

const extended=z.union([
 z.object({stringValue:z.string().max(50000)}).strict(),
 z.object({numberValue:z.number().finite()}).strict(),
 z.object({boolValue:z.boolean()}).strict(),
 z.object({}).strict()
]);
const rule=z.object({
 condition:z.object({type:z.string(),values:z.array(z.object({userEnteredValue:z.string()}).strict()).optional()}).strict(),
 strict:z.boolean().optional()
}).strict();
const cell=z.object({
 userEnteredValue:extended.optional(),effectiveValue:extended.optional(),dataValidation:rule.optional()
}).strict();
const response=z.object({
 spreadsheetId:z.string().min(1),
 properties:z.object({locale:z.literal("es_ES"),timeZone:z.literal("Europe/Madrid")}).strict(),
 sheets:z.array(z.object({
  properties:z.object({title:z.literal("Clientes"),sheetType:z.literal("GRID"),gridProperties:z.object({
   rowCount:z.literal(MAX_GRID_ROWS),columnCount:z.literal(26)
  }).strict()}).strict(),
  data:z.array(z.object({startRow:z.literal(0).optional(),startColumn:z.literal(0).optional(),
   rowData:z.array(z.object({values:z.array(cell).max(11).optional()}).strict()).min(RECORD_CAPACITY+1).max(MAX_GRID_ROWS)
  }).strict()).length(1)
 }).strict()).length(1)
}).strict();
type Cell=z.infer<typeof cell>;
type Extended=z.infer<typeof extended>;
type Value=string|number|boolean|null;
const scalar=(v:Extended|undefined):Value=>{
 if(v===undefined)return null;
 if("stringValue" in v)return v.stringValue;
 if("numberValue" in v)return v.numberValue;
 if("boolValue" in v)return v.boolValue;
 return null;
};
function requireList(c:Cell|undefined,values:readonly string[]){
 const r=c?.dataValidation;
 if(!r||r.strict!==true||r.condition.type!=="ONE_OF_LIST"||
    JSON.stringify(r.condition.values?.map(v=>v.userEnteredValue))!==JSON.stringify(values))throw Error("CLIENT_GRID_VALIDATION");
}
// URL is fixed to the reviewed read endpoint and field mask; callers must
// independently authenticate with the existing read-only identity.
export function clientGridReadUrl(workbookId:string):URL{
 if(!/^[A-Za-z0-9_-]{1,200}$/.test(workbookId))throw Error("CLIENT_WORKBOOK_ID");
 const u=new URL("https://sheets.googleapis.com/v4/spreadsheets/"+workbookId);
 u.searchParams.set("ranges",a1("Clientes","A1:K"+MAX_GRID_ROWS));
 u.searchParams.set("includeGridData","true");
 u.searchParams.set("fields","spreadsheetId,properties(locale,timeZone),sheets(properties(title,sheetType,gridProperties(rowCount,columnCount)),data(startRow,startColumn,rowData(values(userEnteredValue,effectiveValue,dataValidation(condition(type,values(userEnteredValue)),strict)))))");
 return u;
}
// The server-supplied workbook ID is a trusted configuration input, not a user
// selection. The result is internal-only; never log or return the grid to MCP.
export function validateClientGrid(raw:unknown,expectedWorkbookId:string,asOf:string){
 clientGridReadUrl(expectedWorkbookId);
 if(!z.string().datetime().safeParse(asOf).success)throw Error("CLIENT_GRID_TIMESTAMP");
 const parsed=response.safeParse(raw);
 if(!parsed.success)throw Error("CLIENT_GRID_RESPONSE");
 const v=parsed.data;
 if(v.spreadsheetId!==expectedWorkbookId)throw Error("CLIENT_WORKBOOK_MISMATCH");
 const data=v.sheets[0].data[0].rowData;
 const rows=Array.from({length:MAX_GRID_ROWS},(_,i)=>{
  const cells=data[i]?.values??[];
  if(i>0&&i<=RECORD_CAPACITY){
   if(cells[0]?.dataValidation||cells[1]?.dataValidation)throw Error("CLIENT_GRID_VALIDATION");
   requireList(cells[2],["Empresa","Autónomo","Particular"]);
   requireList(cells[3],["Transportes","Automoción","Ambas"]);
   requireList(cells[7],["Identificado","Cualificado","Activo","Inactivo"]);
  }
  return Array.from({length:11},(_,j)=>{
   const c=cells[j],entered=scalar(c?.userEnteredValue),effective=scalar(c?.effectiveValue);
   if(entered!==effective)throw Error("CLIENT_GRID_EFFECTIVE_MISMATCH");
   if(typeof entered==="string"&&entered.startsWith("="))throw Error("CLIENT_GRID_FORMULA");
   return entered;
  });
 });
 if(JSON.stringify(rows[0])!==JSON.stringify(HEADERS.Clientes))throw Error("CLIENT_GRID_HEADER");
 const grid={source:"google-sheets" as const,asOf,rowCount:MAX_GRID_ROWS,rows};
 // Reuse existing record capacity, formula/error, header and duplicate checks.
 clientGridSnapshot(grid);
 return grid;
}
