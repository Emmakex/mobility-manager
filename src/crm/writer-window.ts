// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Root-provisioned one-operation window. The attestation is an operator policy,
// not a technical lock on Google Sheets or proof of effective cloud permissions.
import {z} from "zod";
import {constants,openSync,closeSync,fsyncSync,lstatSync,realpathSync,unlinkSync,writeFileSync} from "node:fs";
import {join,isAbsolute} from "node:path";
const windowSchema=z.object({
 version:z.literal(1),kind:z.literal("supervised-client-write-window"),
 windowId:z.string().uuid(),ownerSubject:z.string().uuid(),
 workbookId:z.string().regex(/^[A-Za-z0-9_-]{20,150}$/),
 projectNumber:z.string().regex(/^[0-9]{6,20}$/),
 openedAt:z.number().int().positive(),expiresAt:z.number().int().positive(),
 exclusiveEditorConfirmed:z.literal(true)
}).strict();
export function parseWriterWindow(raw:unknown){
 const w=windowSchema.parse(raw);
 if(w.expiresAt-w.openedAt<120000||w.expiresAt-w.openedAt>600000)throw Error("WRITER_WINDOW_DURATION");
 return Object.freeze(w);
}
type Window=ReturnType<typeof parseWriterWindow>;
export function createWriterWindowGuard(root:string,w:Window,now=Date.now){
 if(!isAbsolute(root)||realpathSync(root)!==root)throw Error("WRITER_STATE_DIRECTORY");
 const s=lstatSync(root);
 if(!s.isDirectory()||s.uid!==process.getuid?.()||(s.mode&0o7777)!==0o700)throw Error("WRITER_STATE_DIRECTORY");
 const sync=()=>{const fd=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}};
 const create=(name:string)=>{
  const path=join(root,name);
  const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
  try{writeFileSync(fd,"consumed\n");fsyncSync(fd);}finally{closeSync(fd);}
  sync();
  return path;
 };
 const live=(margin=0)=>{const t=now();return Number.isSafeInteger(t)&&t>=w.openedAt&&t+margin<w.expiresAt;};
 let held=false,consumed=false;
 return {
  live,
  async withExclusiveWriter<T>(fn:()=>Promise<T>):Promise<T>{
   if(held||!live(90000))throw Error("WRITER_WINDOW_CLOSED");
   // Crash leaves the lock in place: never clear it automatically on restart.
   const lock=create("operation.lock");held=true;
   try{return await fn();}
   finally{held=false;unlinkSync(lock);sync();}
  },
  async verifyCustody(){
   if(!held||consumed||!live(90000))return false;
   consumed=true;
   // Persistent marker prevents a restart or reissued request using this window.
   create(w.windowId+".consumed");
   return true;
  }
 };
}
