// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Only the fixed systemd-generated credential store, never arbitrary file paths.
// systemd can grant a dynamic UID access through an ACL on root-owned 0440 files.
import {open,constants,lstat} from "node:fs/promises";
import {join} from "node:path";
const DIR="/run/credentials/mobility-writer-denial.service";
const NAMES=["client.json","public-identity.json","tls.crt"] as const;
type Name=typeof NAMES[number];
export function validCredentialMetadata(uid:number,gid:number,mode:number,processUid:number):boolean{
 if(processUid<=0)return false;
 const permissions=mode&0o7777;
 return (uid===processUid&&permissions===0o400)||(uid===0&&gid===0&&permissions===0o440);
}
export async function readWriterSystemCredential(name:Name):Promise<string>{
 if(!NAMES.includes(name)||process.env.CREDENTIALS_DIRECTORY!==DIR||typeof process.getuid!=="function"||process.getuid()===0)throw Error("WRITER_CREDENTIAL_CONTEXT");
 const parent=await lstat(DIR);
 if(!parent.isDirectory()||parent.isSymbolicLink()||(parent.uid!==0&&parent.uid!==process.getuid())||(parent.mode&0o027)!==0)throw Error("WRITER_CREDENTIAL_DIRECTORY");
 const handle=await open(join(DIR,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const s=await handle.stat();
  if(!s.isFile()||!validCredentialMetadata(s.uid,s.gid,s.mode,process.getuid())||s.size<20||s.size>32768)throw Error("WRITER_CREDENTIAL_METADATA");
  const buffer=Buffer.alloc(32769);let length=0;
  while(length<buffer.length){
   const {bytesRead}=await handle.read(buffer,length,buffer.length-length,null);
   if(!bytesRead)break;length+=bytesRead;
  }
  if(length!==s.size||length>32768)throw Error("WRITER_CREDENTIAL_SIZE");
  return buffer.subarray(0,length).toString("utf8");
 }finally{await handle.close();}
}
