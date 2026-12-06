// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Local POSIX preview journal for synthetic laboratory use. No approval or apply capability.
import {constants,openSync,closeSync,readSync,writeFileSync,fsyncSync,fstatSync,lstatSync,linkSync,unlinkSync,realpathSync} from "node:fs";
import {join,isAbsolute} from "node:path";
import {randomUUID,createHash} from "node:crypto";
import {previewClientChange,type ClientChangeInput} from "./client-change-plan.ts";
const MAX_BYTES=32768;
function hash(s:string){return createHash("sha256").update(s,"utf8").digest("hex");}
function fingerprint(s:string){
 if(typeof s!=="string"||!/^[a-f0-9]{64}$/.test(s))throw new RangeError("invalid preview identifier");
 return s;
}
function timestamp(s:string){
 if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s))throw new RangeError("invalid timestamp");
 const t=Date.parse(s);
 if(!Number.isFinite(t)||new Date(t).toISOString()!==s)throw new RangeError("invalid timestamp");
 return s;
}
function directory(path:string){
 if(!isAbsolute(path)||realpathSync(path)!==path)throw new Error("canonical private directory required");
 const st=lstatSync(path);
 if(!st.isDirectory()||st.uid!==process.getuid?.()||(st.mode&0o777)!==0o700)throw new Error("private owner-only directory required");
 return path;
}
function syncDirectory(path:string){
 const fd=openSync(path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
 try{fsyncSync(fd);}finally{closeSync(fd);}
}
function canonical(input:ClientChangeInput,createdAt:string){
 const preview=previewClientChange(input);
 // Fixed order and explicit projection: no arbitrary caller properties retained.
 const snapshot={clientId:preview.clientId,revision:preview.baseRevision,values:{
   "Nombre o empresa":input.snapshot.values["Nombre o empresa"],
   "Sector":input.snapshot.values.Sector,"Municipio":input.snapshot.values.Municipio,"Notas":input.snapshot.values.Notas}};
 const changes=Object.fromEntries(preview.diff.map(d=>[d.field,d.after]));
 const payload={version:1,createdAt:timestamp(createdAt),input:{snapshot,changes},preview};
 return {payload,checksum:hash(JSON.stringify(payload))};
}
function load(path:string,key:string){
 const fd=openSync(join(directory(path),fingerprint(key)+".json"),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
   const st=fstatSync(fd);
   if(!st.isFile()||st.uid!==process.getuid?.()||(st.mode&0o777)!==0o600||st.size<1||st.size>MAX_BYTES)throw new Error("invalid preview file");
   const bytes=Buffer.alloc(MAX_BYTES+1);
   let count=0;
   while(count<bytes.length){
     const n=readSync(fd,bytes,count,bytes.length-count,null);
     if(n===0)break;
     count+=n;
   }
   if(count!==st.size||count>MAX_BYTES)throw new Error("invalid preview file size");
   const raw=bytes.subarray(0,count).toString("utf8");
   const parsed=JSON.parse(raw);
   const rebuilt=canonical(parsed.payload.input,parsed.payload.createdAt);
   if(rebuilt.payload.preview.fingerprint!==key||JSON.stringify(rebuilt)!==raw)throw new Error("preview integrity mismatch");
   return {id:key,createdAt:rebuilt.payload.createdAt,preview:rebuilt.payload.preview,executable:false as const};
 }finally{closeSync(fd);}
}
export function readStoredClientPreview(path:string,key:string){return load(path,key);}
export function storeClientPreview(path:string,input:ClientChangeInput,createdAt:string){
 const root=directory(path),record=canonical(input,createdAt),key=record.payload.preview.fingerprint;
 const raw=JSON.stringify(record);
 if(Buffer.byteLength(raw,"utf8")>MAX_BYTES)throw new RangeError("preview too large");
 const temp=join(root,".pending-"+randomUUID());
 const target=join(root,key+".json");
 const fd=openSync(temp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{
   try{writeFileSync(fd,raw,{encoding:"utf8"});fsyncSync(fd);}finally{closeSync(fd);}
   try{
     linkSync(temp,target);
   }catch(e){
     if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;
     // Exact same preview is idempotent. Never overwrite or repair an existing file.
     const existing=load(root,key);
     syncDirectory(root);
     return {...existing,created:false};
   }
   syncDirectory(root);
   return {...load(root,key),created:true};
 }finally{unlinkSync(temp);syncDirectory(root);}
}
