// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Strictly bounded read-only record projection, shared by worker and gateway.
import {z} from "zod";
import type {CrmReader} from "./reader.ts";
import {CrmReadError} from "./reader.ts";
import {RECORD_CAPACITY} from "./schema.ts";
const id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/);
const line=z.enum(["Transportes","Automoción"]);
const kind=z.enum(["Furgoneta","Turismo"]);
const cents=z.number().int().min(0).max(100_000_000_000_000).nullable();
const page={offset:z.number().int().min(0).max(10000),limit:z.number().int().min(1).max(50)};
const clientArgs=z.object({...page,line:line.optional()}).strict();
const inventoryArgs=z.object({...page,kind:kind.optional()}).strict();
export type RecordKind="clients"|"opportunities"|"inventory";
const client=z.object({id,name:z.string().min(1).max(300).refine(v=>v.trim().length>0&&!v.startsWith("=")),line:z.enum(["Transportes","Automoción","Ambas"]),state:z.enum(["Identificado","Cualificado","Activo","Inactivo"])}).strict();
const opportunity=z.object({id,clientId:id,line,stage:z.enum(["Identificada","Cualificada","Contactada","Negociación","Propuesta","Ganada","Perdida"]),expectedCents:cents}).strict();
const vehicle=z.object({id,kind:z.enum(["Furgoneta","Turismo","Otro"]),state:z.enum(["En evaluación","Disponible","Reservado","Vendido","Retirado"]),askingCents:cents}).strict();
const envelope={source:z.literal("google-sheets"),asOf:z.string().datetime(),total:z.number().int().min(0).max(RECORD_CAPACITY),nextOffset:z.number().int().min(1).max(RECORD_CAPACITY).nullable()};
const clientPage=z.object({...envelope,rows:z.array(client).max(50)}).strict();
const oppPage=z.object({...envelope,rows:z.array(opportunity).max(50)}).strict();
const invPage=z.object({...envelope,rows:z.array(vehicle).max(50)}).strict();
export function parseRecordPage(type:RecordKind,value:unknown,args:{offset:number;limit:number;line?:string;kind?:string}){
  const v=type==="clients"?clientPage.parse(value):type==="opportunities"?oppPage.parse(value):invPage.parse(value);
  const count=Math.max(0,Math.min(args.limit,v.total-args.offset));
  if(v.rows.length!==count||v.nextOffset!==(args.offset+count<v.total?args.offset+count:null)||new Set(v.rows.map(r=>r.id)).size!==count)throw new CrmReadError("RECORD_PAGE_INVALID");
  if(args.line&&v.rows.some(r=>!("line" in r)||r.line!==args.line&&!(type==="clients"&&r.line==="Ambas")))throw new CrmReadError("RECORD_FILTER_INVALID");
  if(args.kind&&v.rows.some(r=>!("kind" in r)||r.kind!==args.kind))throw new CrmReadError("RECORD_FILTER_INVALID");
  return v;
}
export function recordRoute(type:RecordKind,args:unknown){
  const a=type==="inventory"?inventoryArgs.parse(args):clientArgs.parse(args);
  const q=new URLSearchParams({offset:String(a.offset),limit:String(a.limit)});
  if("line" in a&&a.line)q.set("line",a.line);
  if("kind" in a&&a.kind)q.set("kind",a.kind);
  return "/"+type+"?"+q.toString();
}
export function parseRecordRoute(path:string):{type:RecordKind;args:{offset:number;limit:number;line?:z.infer<typeof line>;kind?:z.infer<typeof kind>}}{
  const match=/^\/(clients|opportunities|inventory)\?(.{1,160})$/.exec(path);
  if(!match)throw new CrmReadError("RECORD_ROUTE_INVALID");
  const type=match[1] as RecordKind,q=new URLSearchParams(match[2]);
  const offset=q.get("offset"),limit=q.get("limit");
  if(!offset||!limit||!/^\d{1,5}$/.test(offset)||!/^\d{1,2}$/.test(limit))throw new CrmReadError("RECORD_ROUTE_INVALID");
  const base={offset:Number(offset),limit:Number(limit)};
  const args=type==="inventory"?inventoryArgs.parse({...base,...(q.has("kind")?{kind:q.get("kind")}: {})}):clientArgs.parse({...base,...(q.has("line")?{line:q.get("line")}: {})});
  if(recordRoute(type,args)!==path)throw new CrmReadError("RECORD_ROUTE_INVALID");
  return {type,args};
}
export async function readRecordRoute(reader:CrmReader,path:string){
  const {type,args}=parseRecordRoute(path);
  const result=type==="clients"?await reader.listClients(args,args.line):type==="opportunities"?await reader.listOpportunities(args,"line" in args?args.line:undefined):await reader.listInventory(args,args.kind);
  return parseRecordPage(type,result,args);
}
