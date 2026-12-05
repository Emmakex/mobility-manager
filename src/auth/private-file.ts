import {open,constants} from "node:fs/promises";
import {isAbsolute} from "node:path";
import {CrmReadError} from "../crm/reader.ts";

// Private Linux/macOS staging only. Reject symlinks, non-regular files and group/world access.
export async function readPrivateFile(path:string, maxBytes:number):Promise<string>{
  try{
    if(!isAbsolute(path)||typeof process.getuid!=="function")throw Error();
    const handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try{
      const stat=await handle.stat();
      if(!stat.isFile()||stat.uid!==process.getuid()||(stat.mode&0o077)!==0||stat.size<20||stat.size>maxBytes)throw Error();
      const buffer=Buffer.alloc(maxBytes+1);let length=0;
      while(length<buffer.length){
        const {bytesRead}=await handle.read(buffer,length,buffer.length-length,null);
        if(!bytesRead)break;length+=bytesRead;
      }
      if(length<20||length>maxBytes)throw Error();
      return buffer.subarray(0,length).toString("utf8");
    }finally{await handle.close();}
  }catch{throw new CrmReadError("INVALID_CREDENTIAL");}
}
