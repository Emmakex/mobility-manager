// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure, non-executable CRM client edit preview. Hash is a review fingerprint, not authorization.
import {createHash} from "node:crypto";
const fields=["Nombre o empresa","Sector","Municipio","Notas"] as const;
type Field=typeof fields[number];
type Values=Readonly<Record<Field,string>>;
export type ClientSnapshot=Readonly<{clientId:string;revision:string;values:Values}>;
export type ClientChangeInput=Readonly<{snapshot:ClientSnapshot;changes:Readonly<Partial<Values>>}>;
function identifier(s:string){
 if(typeof s!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(s))throw new RangeError("invalid client identifier");
 return s;
}
function revision(s:string){
 if(typeof s!=="string"||!/^[a-f0-9]{64}$/.test(s))throw new RangeError("invalid snapshot revision");
 return s;
}
function value(field:Field,v:unknown){
 const max=field==="Notas"?1000:160;
 if(typeof v!=="string"||v.length>max||/[\u0000-\u001f\u007f]/.test(v)||/^[\s\uFEFF]*[=+\-@]/.test(v))throw new RangeError("invalid literal field value");
 if(field==="Nombre o empresa"&&!v.trim())throw new RangeError("client name required");
 return v;
}
function object(v:unknown){
 if(!v||typeof v!=="object"||Array.isArray(v)||Object.getPrototypeOf(v)!==Object.prototype)throw new RangeError("plain object required");
 return v as Record<string,unknown>;
}
function digest(v:unknown){return createHash("sha256").update(JSON.stringify(v),"utf8").digest("hex");}
export function previewClientChange(input:ClientChangeInput){
 const snapshot=input.snapshot,clientId=identifier(snapshot.clientId),baseRevision=revision(snapshot.revision);
 const before=object(snapshot.values),patch=object(input.changes);
 if(Object.keys(before).length!==fields.length||fields.some(f=>!Object.hasOwn(before,f)))throw new RangeError("incomplete client snapshot");
 const keys=Object.keys(patch);
 if(keys.length===0||keys.some(k=>!fields.some(f=>f===k)))throw new RangeError("unsupported change field");
 const diff:{field:Field;before:string;after:string}[]=[];
 const baseline=fields.map(field=>({field,value:value(field,before[field])}));
 for(const b of baseline){
   if(!Object.hasOwn(patch,b.field))continue;
   const after=value(b.field,patch[b.field]);
   if(after!==b.value)diff.push({field:b.field,before:b.value,after});
 }
 if(!diff.length)throw new RangeError("no effective changes");
 const payload={version:1,table:"Clientes",clientId,baseRevision,baselineDigest:digest(baseline),diff};
 return {...payload,fingerprint:digest(payload),status:"preview-only" as const,requiresReview:true,executable:false as const};
}
export function compareClientPreview(input:ClientChangeInput,expectedFingerprint:string){
 revision(expectedFingerprint);
 const current=previewClientChange(input);
 return {matches:current.fingerprint===expectedFingerprint,fingerprint:current.fingerprint,executable:false as const};
}
