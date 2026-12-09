// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure Sheets write preparation/reconciliation. No credentials, network or authorization.
// Only a future trusted, exclusive writer may consume the generated RAW request.
import {z} from "zod";
import {createHash} from "node:crypto";
import {HEADERS,RECORD_CAPACITY,MAX_GRID_ROWS,a1} from "./schema.ts";
import {compareClientOperation,type previewClientOperation} from "./client-operation-plan.ts";
const cell=z.union([z.string().max(50000),z.number().finite(),z.boolean(),z.null()]);
const grid=z.object({source:z.literal("google-sheets"),asOf:z.string().datetime(),rowCount:z.number().int().min(RECORD_CAPACITY+1).max(MAX_GRID_ROWS),rows:z.array(z.array(cell).max(11)).max(MAX_GRID_ROWS)}).strict();
type Grid=z.infer<typeof grid>;
type Cell=z.infer<typeof cell>;
type Plan=ReturnType<typeof previewClientOperation>;
const hash=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const empty=(v:Cell|undefined)=>v===null||v===undefined||v==="";
const rowSchema=z.object({id:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/),name:z.string().min(1).max(160),line:z.enum(["Transportes","Automoción","Ambas"]),state:z.enum(["Identificado","Cualificado","Activo","Inactivo"])}).strict();
const errorCells=new Set(["#REF!","#DIV/0!","#VALUE!","#N/A","#NAME?","#NUM!","#NULL!","#ERROR!","#SPILL!"]);
function parse(raw:unknown){
 const g=grid.parse(raw);
 if(g.rows.length>g.rowCount||JSON.stringify(g.rows[0])!==JSON.stringify(HEADERS.Clientes))throw Error("CLIENT_GRID_SCHEMA");
 const rows=Array.from({length:g.rowCount},(_,i)=>Array.from({length:11},(_,j)=>empty(g.rows[i]?.[j])?null:g.rows[i][j]));
 const records:{index:number;record:z.infer<typeof rowSchema>}[]=[];
 for(let i=1;i<rows.length;i++){
  const row=rows[i];
  if(row.every(empty))continue;
  if(i>RECORD_CAPACITY)throw Error("CLIENT_GRID_CAPACITY");
  // FORMULA-rendered source must not contain formulas, even those returning an empty string.
  if(row.some(c=>typeof c==="string"&&(c.startsWith("=")||errorCells.has(c))))throw Error("CLIENT_GRID_FORMULA");
  records.push({index:i,record:rowSchema.parse({id:row[0],name:row[1],line:row[3],state:row[7]})});
 }
 if(new Set(records.map(r=>r.record.id)).size!==records.length)throw Error("CLIENT_GRID_DUPLICATE_ID");
 return {g,rows,records};
}
export function clientGridSnapshot(rawGrid:unknown){
 const {g,records}=parse(rawGrid);
 return {source:"google-sheets" as const,asOf:g.asOf,rows:records.map(r=>r.record)};
}
function requestCommand(p:Plan){
 if(p.operation==="create"){
  if(p.changes.length!==4||p.changes.some((c,i)=>c.field!==["ID cliente","Nombre o empresa","Línea","Estado"][i]||c.before!==null)||p.changes[0].after!==p.clientId||p.changes[3].after!=="Identificado")throw Error("CLIENT_PLAN_FIELDS");
  return {operation:"create",clientId:p.clientId,name:p.changes[1].after,line:p.changes[2].after};
 }
 if(p.operation!=="rename"||p.changes.length!==1||p.changes[0].field!=="Nombre o empresa")throw Error("CLIENT_PLAN_FIELDS");
 return {operation:"rename",clientId:p.clientId,name:p.changes[0].after};
}
export function prepareClientCellWrite(p:Plan,rawGrid:unknown,at:string){
 const {g,rows,records}=parse(rawGrid),command=requestCommand(p);
 const snapshot={source:"google-sheets",asOf:g.asOf,rows:records.map(r=>r.record)};
 const result=compareClientOperation(p.context,snapshot,command,p.fingerprint,at);
 if(!result.matches)throw Error("CLIENT_PLAN_STALE");
 // Recheck the exact plan payload, not just its claimed digest.
 const payload={version:p.version,table:p.table,operation:p.operation,clientId:p.clientId,context:p.context,baseDigest:p.baseDigest,changes:p.changes};
 if(hash(payload)!==p.fingerprint||p.version!==1||p.table!=="Clientes"||p.executable!==false||p.requiresReview!==true||p.status!=="preview-only")throw Error("CLIENT_PLAN_INTEGRITY");
 const index=p.operation==="create"?rows.findIndex((r,i)=>i>0&&i<=RECORD_CAPACITY&&r.every(empty)):records.find(r=>r.record.id===p.clientId)?.index??-1;
 if(index<1)throw Error("CLIENT_ROW_UNAVAILABLE");
 if(p.operation==="rename"&&rows[index][1]!==p.changes[0].before)throw Error("CLIENT_NAME_CHANGED");
 const changes=p.operation==="create"?[[0,p.changes[0].after],[1,p.changes[1].after],[3,p.changes[2].after],[7,p.changes[3].after]] as const:[[1,p.changes[0].after]] as const;
 const after=rows.map(row=>row.slice());
 for(const [column,value] of changes)after[index][column]=value;
 const data=changes.map(([column,value])=>({range:a1("Clientes",String.fromCharCode(65+column)+(index+1)),majorDimension:"ROWS" as const,values:[[value]]}));
 return Object.freeze({requestId:p.context.requestId,fingerprint:p.fingerprint,row:index+1,gridBefore:hash(rows),gridAfter:hash(after),body:{valueInputOption:"RAW" as const,data},executable:false as const});
}
// Never retry after an ambiguous response. Exact before/after observations are
// reconciliation evidence only, not proof of which process made a change.
export function reconcileClientCellWrite(prepared:ReturnType<typeof prepareClientCellWrite>,rawGrid:unknown){
 const {rows}=parse(rawGrid),observed=hash(rows);
 return observed===prepared.gridAfter?"expected-state-observed":observed===prepared.gridBefore?"prior-state-observed":"conflict";
}
